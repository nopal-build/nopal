import type { LoaderFunctionArgs, ActionFunctionArgs } from "react-router";
import { guest } from "../util/pdfRequests.server";
async function handle(request: Request) {
  const result = await guest(request);
  return result instanceof Response
    ? result
    : Response.json(result, {
        headers: { "Cache-Control": "private, no-store" },
      });
}
export const loader = ({ request }: LoaderFunctionArgs) => handle(request);
export const action = ({ request }: ActionFunctionArgs) => handle(request);
