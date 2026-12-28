import serverless from "serverless-http";
import { app } from "../../server.js";

// Encaminha as rotas Express existentes para uma Netlify Function.
const handler = serverless(app, {
  binary: ["audio/*", "image/*", "application/octet-stream"]
});

export const config = { path: "/api/*" };
export { handler };
