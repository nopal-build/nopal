use axum::{
    Json, Router,
    extract::{DefaultBodyLimit, Path, Request, State},
    http::{HeaderMap, Method, StatusCode, header},
    middleware::{self, Next},
    response::{Html, IntoResponse, Redirect, Response},
    routing::{get, post},
};
use serde::{Deserialize, Serialize};
use std::{
    env, io,
    path::PathBuf,
    process::Stdio,
    sync::{Arc, Mutex},
    time::Duration,
};
use tokio::{
    net::{TcpListener, UnixListener},
    process::Command,
    time::timeout,
};

const LOCAL: &str = "127.0.0.1:8787";
type Error = (StatusCode, &'static str);

struct Dashboard {
    cli: PathBuf,
    domain: String,
    socket: bool,
    job: Mutex<Option<Job>>,
}
type App = Arc<Dashboard>;

#[derive(Clone, Serialize)]
struct Job {
    action: &'static str,
    target: String,
    status: &'static str,
    message: &'static str,
}

#[derive(Serialize)]
struct Instance {
    name: String,
    branch: String,
    containers: u32,
    app: String,
    www: String,
    mail: String,
}

fn parse_instance(line: &str, domain: &str) -> Option<Instance> {
    let mut fields = line.split('\t');
    let name = fields.next()?;
    let containers = fields.next()?.parse().ok()?;
    let branch = fields.next()?;
    if fields.next().is_some()
        || name.is_empty()
        || name.len() > 30
        || !name
            .bytes()
            .all(|b| b.is_ascii_lowercase() || b.is_ascii_digit() || b == b'-')
    {
        return None;
    }
    Some(Instance {
        name: name.into(),
        branch: branch.into(),
        containers,
        app: format!("https://{name}.{domain}"),
        www: format!("https://www-{name}.{domain}"),
        mail: format!("https://mail-{name}.{domain}"),
    })
}

impl Dashboard {
    fn command(&self) -> Command {
        let mut cmd = Command::new(&self.cli);
        cmd.stdin(Stdio::null())
            .env("GIT_TERMINAL_PROMPT", "0")
            .kill_on_drop(true);
        cmd
    }

    async fn instances(&self) -> Result<Vec<Instance>, Error> {
        let failure = (
            StatusCode::SERVICE_UNAVAILABLE,
            "Cannot list instances. Check devbox ls --tsv on the host.",
        );
        let output = timeout(
            Duration::from_secs(8),
            self.command().args(["ls", "--tsv"]).output(),
        )
        .await
        .map_err(|_| failure)?
        .map_err(|_| failure)?;
        if !output.status.success() {
            return Err(failure);
        }
        String::from_utf8_lossy(&output.stdout)
            .lines()
            .map(|line| parse_instance(line, &self.domain).ok_or(failure))
            .collect()
    }

    fn start(self: App, action: &'static str, target: String) -> Result<StatusCode, Error> {
        let mut job = Job {
            action,
            target,
            status: "running",
            message: "Working…",
        };
        {
            let mut last = self.job.lock().unwrap();
            if last.as_ref().is_some_and(|j| j.status == "running") {
                return Err((StatusCode::CONFLICT, "Another devbox operation is running."));
            }
            *last = Some(job.clone());
        }
        // Keep builds alive across page reloads. CLI output stays in the host journal.
        tokio::spawn(async move {
            let result = self.command().args([action, &job.target]).status().await;
            (job.status, job.message) = match result {
                Ok(status) if status.success() => ("success", "Done."),
                Ok(_) => ("failed", "Check the dashboard service log on the host."),
                Err(_) => (
                    "failed",
                    "Could not run bin/devbox. Check DEVBOX_REPO and permissions.",
                ),
            };
            *self.job.lock().unwrap() = Some(job);
        });
        Ok(StatusCode::ACCEPTED)
    }
}

#[derive(Serialize)]
struct Snapshot {
    instances: Vec<Instance>,
    selected: Option<String>,
    logs: String,
    job: Option<Job>,
}

fn selected<'a>(headers: &HeaderMap, instances: &'a [Instance]) -> Option<&'a Instance> {
    let name = headers
        .get(header::COOKIE)?
        .to_str()
        .ok()?
        .split(';')
        .find_map(|c| c.trim().strip_prefix("devbox_instance="))?;
    instances.iter().find(|i| i.name == name)
}

async fn snapshot(State(app): State<App>, headers: HeaderMap) -> Result<Json<Snapshot>, Error> {
    let instances = app.instances().await?;
    Ok(Json(Snapshot {
        selected: selected(&headers, &instances).map(|i| i.name.clone()),
        instances,
        logs: format!("https://logs.{}", app.domain),
        job: app.job.lock().unwrap().clone(),
    }))
}

async fn go(
    State(app): State<App>,
    headers: HeaderMap,
    Path(service): Path<String>,
) -> Result<Redirect, Error> {
    let instances = app.instances().await?;
    let Some(instance) = selected(&headers, &instances).filter(|i| i.containers > 0) else {
        return Ok(Redirect::temporary("/"));
    };
    Ok(Redirect::temporary(match service.as_str() {
        "app" => &instance.app,
        "www" => &instance.www,
        "mail" => &instance.mail,
        _ => return Err((StatusCode::NOT_FOUND, "Unknown service")),
    }))
}

#[derive(Deserialize)]
struct Branch {
    branch: String,
}
#[derive(Deserialize)]
struct Name {
    name: String,
}

async fn up(
    State(app): State<App>,
    Json(Branch { branch }): Json<Branch>,
) -> Result<StatusCode, Error> {
    if branch.len() > 255
        || !branch.starts_with(|c: char| c.is_ascii_alphanumeric())
        || !branch
            .bytes()
            .all(|b| b.is_ascii_alphanumeric() || b"-_/.".contains(&b))
        || !Command::new("git")
            .args(["check-ref-format", "--branch", &branch])
            .stdout(Stdio::null())
            .status()
            .await
            .is_ok_and(|s| s.success())
    {
        return Err((
            StatusCode::BAD_REQUEST,
            "Use a Git branch beginning with a letter or number, then letters, numbers, -, _, / or .",
        ));
    }
    app.start("up", branch)
}

async fn existing(app: &Dashboard, name: &str) -> Result<Instance, Error> {
    app.instances()
        .await?
        .into_iter()
        .find(|i| i.name == name)
        .ok_or((StatusCode::NOT_FOUND, "Unknown instance"))
}

async fn sync_website(
    State(app): State<App>,
    Json(Name { name }): Json<Name>,
) -> Result<StatusCode, Error> {
    if existing(&app, &name).await?.containers == 0 {
        return Err((
            StatusCode::CONFLICT,
            "Start the instance before syncing its website.",
        ));
    }
    app.start("sync-website", name)
}

async fn down(
    State(app): State<App>,
    Json(Name { name }): Json<Name>,
) -> Result<StatusCode, Error> {
    existing(&app, &name).await?;
    app.start("down", name)
}

async fn select(
    State(app): State<App>,
    Json(Name { name }): Json<Name>,
) -> Result<impl IntoResponse, Error> {
    existing(&app, &name).await?;
    let secure = if app.socket { "; Secure" } else { "" };
    Ok((
        StatusCode::NO_CONTENT,
        [(
            header::SET_COOKIE,
            format!(
                "devbox_instance={name}; Path=/; Max-Age=31536000; HttpOnly; SameSite=Lax{secure}"
            ),
        )],
    ))
}

async fn guard(State(app): State<App>, req: Request, next: Next) -> Response {
    let host = if app.socket { &app.domain } else { LOCAL };
    let headers = req.headers();
    if !headers.get(header::HOST).is_some_and(|h| h == host)
        || (req.method() == Method::POST && !headers.get("x-devbox").is_some_and(|h| h == "1"))
    {
        return StatusCode::FORBIDDEN.into_response();
    }
    let mut response = next.run(req).await;
    response
        .headers_mut()
        .insert(header::CACHE_CONTROL, "no-store".parse().unwrap());
    response
        .headers_mut()
        .insert(header::X_FRAME_OPTIONS, "DENY".parse().unwrap());
    response
}

#[cfg(test)]
mod tests;

#[tokio::main]
async fn main() -> io::Result<()> {
    let socket = env::var_os("DEVBOX_SOCKET");
    let repo = env::var_os("DEVBOX_REPO")
        .map(PathBuf::from)
        .unwrap_or_else(|| {
            PathBuf::from(env::var_os("HOME").expect("set HOME or DEVBOX_REPO")).join("code/nopal")
        });
    let app = Arc::new(Dashboard {
        cli: env::var_os("DEVBOX_CLI")
            .map(PathBuf::from)
            .unwrap_or_else(|| repo.join("bin/devbox")),
        domain: env::var("DEVBOX_DOMAIN").unwrap_or_else(|_| "dev.nopal.green".into()),
        socket: socket.is_some(),
        job: Mutex::new(None),
    });
    let routes = routes(app);
    if let Some(path) = socket {
        axum::serve(UnixListener::bind(path)?, routes).await
    } else {
        eprintln!("Devbox dashboard: http://{LOCAL}");
        axum::serve(TcpListener::bind(LOCAL).await?, routes).await
    }
}

fn routes(app: App) -> Router {
    Router::new()
        .route(
            "/",
            get(|| async { Html(include_str!("../static/index.html")) }),
        )
        .route(
            "/app.js",
            get(|| async {
                (
                    [(header::CONTENT_TYPE, "text/javascript")],
                    include_str!("../static/app.js"),
                )
            }),
        )
        .route(
            "/style.css",
            get(|| async {
                (
                    [(header::CONTENT_TYPE, "text/css")],
                    include_str!("../static/style.css"),
                )
            }),
        )
        .route("/api", get(snapshot))
        .route("/api/up", post(up))
        .route("/api/down", post(down))
        .route("/api/sync-website", post(sync_website))
        .route("/api/select", post(select))
        .route("/go/{service}", get(go))
        .layer(DefaultBodyLimit::max(1024))
        .layer(middleware::from_fn_with_state(app.clone(), guard))
        .with_state(app)
}
