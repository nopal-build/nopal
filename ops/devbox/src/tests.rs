use super::*;
use axum::body::Body;
use std::{fs, os::unix::fs::PermissionsExt};
use tower::ServiceExt;

fn fixture() -> (tempfile::TempDir, App) {
    let dir = tempfile::tempdir().unwrap();
    let cli = dir.path().join("devbox");
    fs::write(
        &cli,
        r#"#!/bin/sh
case "$1 $2" in
  'ls --tsv') printf 'main\t7\tmain\nfeat-one\t0\tfeat/one\nconflict\t1\tfeat/conflict\n' ;;
    'sync-website main') exit 0 ;;
    'sync-website conflict') exit 1 ;;
  'up feat/one') exit 0 ;;
  'down main') exit 1 ;;
  *) exit 2 ;;
esac
"#,
    )
    .unwrap();
    fs::set_permissions(&cli, fs::Permissions::from_mode(0o700)).unwrap();
    (
        dir,
        Arc::new(Dashboard {
            cli,
            domain: "dev.example".into(),
            socket: true,
            job: Mutex::new(None),
        }),
    )
}

async fn send(app: &App, path: &str, body: &'static str, cookie: &str) -> Response {
    let req = Request::builder()
        .uri(path)
        .method(if body.is_empty() { "GET" } else { "POST" })
        .header(header::HOST, "dev.example")
        .header(header::COOKIE, cookie)
        .header(header::CONTENT_TYPE, "application/json")
        .header("X-Devbox", "1")
        .body(Body::from(body))
        .unwrap();
    routes(app.clone()).oneshot(req).await.unwrap()
}

#[tokio::test]
async fn bookmarks_follow_browser_selection_only_for_running_instances() {
    let (_dir, app) = fixture();
    let response = send(&app, "/api/select", r#"{"name":"main"}"#, "").await;
    let cookie = response.headers()[header::SET_COOKIE].to_str().unwrap();
    assert!(cookie.contains("Secure"));
    let cookie = cookie.split(';').next().unwrap();
    for (service, prefix) in [("app", ""), ("www", "www-"), ("mail", "mail-")] {
        let r = send(&app, &format!("/go/{service}"), "", cookie).await;
        assert_eq!(
            r.headers()[header::LOCATION],
            format!("https://{prefix}main.dev.example")
        );
        assert_eq!(r.headers()[header::CACHE_CONTROL], "no-store");
    }
    for cookie in ["", "devbox_instance=feat-one", "devbox_instance=unknown"] {
        assert_eq!(
            send(&app, "/go/app", "", cookie).await.headers()[header::LOCATION],
            "/"
        );
    }
}

#[tokio::test]
async fn rejects_wrong_host_unmarked_posts_and_invalid_targets() {
    let (_dir, app) = fixture();
    for (method, host, path) in [
        ("GET", "other.example", "/api/up"),
        ("POST", "dev.example", "/api/up"),
        ("POST", "dev.example", "/api/sync-website"),
    ] {
        let req = Request::builder()
            .method(method)
            .uri(path)
            .header(header::HOST, host)
            .body(Body::empty())
            .unwrap();
        assert_eq!(
            routes(app.clone()).oneshot(req).await.unwrap().status(),
            StatusCode::FORBIDDEN
        );
    }
    assert_eq!(
        send(&app, "/api/down", r#"{"name":"../main"}"#, "")
            .await
            .status(),
        StatusCode::NOT_FOUND
    );
    for (body, expected) in [
        (r#"{"name":"unknown"}"#, StatusCode::NOT_FOUND),
        (r#"{"name":"feat-one"}"#, StatusCode::CONFLICT),
    ] {
        assert_eq!(
            send(&app, "/api/sync-website", body, "").await.status(),
            expected
        );
    }
    for body in [r#"{"branch":"--help"}"#, r#"{"branch":"feature/../test"}"#] {
        assert_eq!(
            send(&app, "/api/up", body, "").await.status(),
            StatusCode::BAD_REQUEST
        );
    }
    assert!(app.job.lock().unwrap().is_none());
}

#[tokio::test]
async fn lifecycle_reports_cli_outcome_and_rejects_overlap() {
    let (_dir, app) = fixture();
    for (path, body, expected) in [
        ("/api/up", r#"{"branch":"feat/one"}"#, "success"),
        ("/api/down", r#"{"name":"main"}"#, "failed"),
        ("/api/sync-website", r#"{"name":"main"}"#, "success"),
        ("/api/sync-website", r#"{"name":"conflict"}"#, "failed"),
    ] {
        assert_eq!(
            send(&app, path, body, "").await.status(),
            StatusCode::ACCEPTED
        );
        assert_eq!(
            app.clone().start("up", "main".into()).unwrap_err().0,
            StatusCode::CONFLICT
        );
        timeout(Duration::from_secs(3), async {
            loop {
                let job = app.job.lock().unwrap().clone().unwrap();
                assert_eq!(job.action, path.strip_prefix("/api/").unwrap());
                if job.status != "running" {
                    assert_eq!(job.status, expected);
                    break;
                }
                tokio::time::sleep(Duration::from_millis(10)).await;
            }
        })
        .await
        .unwrap();
    }
}
