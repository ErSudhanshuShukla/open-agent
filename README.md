# QuietChat

An open-source AI chat assistant whose abilities come from tools (plugins), starting with a calculator and current time. Users can sign up, log in, create chats, and send messages; a LangChain agent chooses tools when useful and streams its replies to the browser. Students contribute tools and features through claimed GitHub issues and pull requests.

## Run locally

1. Install Node.js 24 and Docker Compose.
2. Copy `server/.env.example` to `server/.env`; set two distinct random JWT secrets of at least 32 characters and a Cohere API key. Google sign-in is optional; configure it below.

   `CALENDARIFIC_API_KEY` is optional. It is only needed for the public holidays tool. The server starts without it, and that tool returns an error until the key is set (see `server/.env.example`).
3. Run `docker compose up --build`.
4. Open `http://localhost:5173`. Edits to `server/` and `client/` reload automatically.

### Compose files

- `compose.yaml` contains shared services and settings only.
- `compose.override.yaml` is loaded automatically for development and contains dev commands, published ports, and bind mounts.
- `compose.prod.yaml` will hold production-only settings; it is being added by the Production Docker setup issue.

Compose merges lists such as `ports` and `volumes`, so keep environment-specific settings out of the shared base.

Inspect the merged development config with `docker compose config`, or inspect only the base with `docker compose -f compose.yaml config`.

**Windows:** keep the repository inside WSL. File changes made on the Windows file system often do not reach bind-mounted containers, which stops hot reload.

If port `27017` is already in use on your machine, use another localhost port, for example `MONGO_PORT=27018 docker compose up --build`.

**Reset:** `docker compose down` stops the services but preserves the database volume. `docker compose down -v` also **deletes the database volume and its data**.

After changing dependencies, run `docker compose up --build` again. Each container keeps its own `node_modules` volume; if a new package still is not found, recreate it with `docker compose up --build --renew-anon-volumes`.

## Google sign-in setup

1. In Google Cloud Console, create an OAuth 2.0 Client ID with application type **Web application**.
2. Under **Authorized redirect URIs**, add `http://localhost:5173/api/auth/google/callback`. Use the exact origin you open in the browser, including its hostname and port. In production, use the HTTPS origin that serves the app and proxies `/api` to Express.
3. Set these values in `server/.env`, then restart the server. Docker Compose reads this file automatically. Do not put the secret in the client or commit it.

   ```dotenv
   GOOGLE_CLIENT_ID=your-web-client-id
   GOOGLE_CLIENT_SECRET=your-web-client-secret
   GOOGLE_CALLBACK_URL=http://localhost:5173/api/auth/google/callback
   ```

Both auth screens start the same Passport.js flow at `GET /api/auth/google`. Passport exchanges Google's authorization code on the server. QuietChat checks OAuth state and requires a verified Google email, then creates an account or signs in an existing one. A matching email links to the existing account without removing password login. Leave both credentials blank to keep password sign-in available without Google.

Client checks: `cd client && npm run typecheck && npm run lint && npm test && npm run build`.

## Stopping a streaming reply

When you stop a reply (or disconnect mid-stream):

- Your sent **user message is saved**.
- Any **partial assistant reply is not saved**. It stays visible in the open tab until you reload or switch chats, then disappears.
- If the assistant reply **completed before the disconnect**, it stays saved.
- In-flight model requests, network tool calls, and automatic title generation are aborted when the client disconnects.
