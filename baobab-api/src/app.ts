import express from "express";
import cors from "cors";
import { healthRouter } from "./routes/health";
import { dbCheckRouter } from "./routes/dbCheck";
import { personsRouter } from "./routes/persons";
import { relationshipsRouter } from "./routes/relationships";
import { relationshipRequestsRouter } from "./routes/relationshipRequests";
import { authRouter } from "./routes/auth";
import { notificationsRouter } from "./routes/notifications";
import { adminRouter } from "./routes/admin";
import { chatRouter } from "./routes/chat";
import { profileSearchRouter } from "./routes/profileSearch";
import { pushRouter } from "./routes/push";
import { originSearchRouter } from "./routes/originSearch";

const app = express();

// En production, CORS_ORIGIN = adresse du site (ex. https://baobab-web.pages.dev). Plusieurs adresses : séparées par des virgules.
const allowedOrigins = (process.env.CORS_ORIGIN ?? "")
  .split(",")
  .map((o) => o.trim().replace(/\/$/, ""))
  .filter(Boolean);
app.use(cors(allowedOrigins.length > 0 ? { origin: allowedOrigins } : undefined));
app.use(express.json({ limit: "2mb" }));

app.get("/", (_req, res) => {
  res.json({
    ok: true,
    message: "Welcome to Baobab API",
    docs: [
      "/health",
      "/db-check",
      "/persons",
      "/persons/search?q=",
      "/persons/:personId",
      "/persons/:personId/family-tree",
      "/persons/:personId/consanguinity",
      "/persons/:personId/pending-approvals",
      "/relationships",
      "/relationship-requests",
      "/relationship-requests/propose",
      "/auth/login",
      "/auth/send-otp",
      "/auth/verify-otp",
      "/auth/refresh",
      "/auth/logout",
      "/auth/me",
      "/auth/set-pin",
      "/auth/change-pin",
      "/notifications",
      "/profile-search",
      "/origin-search",
      "/persons/:personId/family-tree/export?format=svg",
      "/admin/diagnostics"
    ]
  });
});

app.use("/health", healthRouter);
app.use("/db-check", dbCheckRouter);
app.use("/persons", personsRouter);
app.use("/relationships", relationshipsRouter);
app.use("/relationship-requests", relationshipRequestsRouter);
app.use("/auth", authRouter);
app.use("/notifications", notificationsRouter);
app.use("/admin", adminRouter);
app.use("/chat", chatRouter);
app.use("/profile-search", profileSearchRouter);
app.use("/push", pushRouter);
app.use("/origin-search", originSearchRouter);

app.use((err: unknown, _req: express.Request, res: express.Response, _next: express.NextFunction) => {
  const message = err instanceof Error ? err.message : "Unexpected error";
  res.status(500).json({ ok: false, message });
});

export { app };
