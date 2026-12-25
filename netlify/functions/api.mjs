import serverless from "serverless-http";
import { connectLambda } from "@netlify/blobs";
import { app } from "../../server.js";

const expressHandler = serverless(app, {
  binary: ["audio/*", "image/*", "application/octet-stream"]
});

// Inicializa o contexto de Blobs do Netlify em cada invocação Lambda.
export const handler = async (event, context) => {
  connectLambda(event);
  return expressHandler(event, context);
};

export const config = { path: "/api/*" };
