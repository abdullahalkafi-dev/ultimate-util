# VPS deployment guide (`ultimate-util.joura.info`)

This project runs on a single VPS using Docker Compose (`mongo`, `backend`, `frontend`) behind an HTTPS reverse proxy (Caddy or Nginx).

## 1. Prerequisites on the VPS
- DNS `A` (and optional `AAAA`) record for `ultimate-util.joura.info` pointing to your VPS IP.
- Docker Engine with Docker Compose v2 installed (`docker compose version`).
- Ports `80` and `443` open in your firewall (`ufw allow 80,443/tcp`).

## 2. Production `.env`
Create `.env` in the repository root on the VPS (never commit `.env` to git):

```env
MONGO_URI=mongodb://mongo:27017/ultimate-util?replicaSet=rs0
NODE_ENV=production

# Generate a strong random secret: openssl rand -hex 32
JWT_SECRET=replace-with-at-least-32-chars-of-random-hex

AUTH_MODE=google
GOOGLE_CLIENT_ID=your-client-id.apps.googleusercontent.com
GOOGLE_CLIENT_SECRET=your-client-secret

APP_URL=https://ultimate-util.joura.info
API_PORT=4000
FRONTEND_PORT=3000
BACKEND_HOST_PORT=4000
```

Bind ports to loopback only if you want all traffic forced through the reverse proxy (`FRONTEND_PORT=127.0.0.1:3000`, or block `3000` / `4000` in the firewall).

## 3. Start the stack
```bash
git clone <your-repo-url> ultimate-util
cd ultimate-util
# Create .env using step 2 above, then:
docker compose up -d --build
```
Check container health:
```bash
docker compose ps
docker compose logs -f backend frontend
```

## 4. Reverse proxy (HTTPS)

### Option A: Caddy (automatic Let's Encrypt HTTPS)
```caddy
ultimate-util.joura.info {
  request_body {
    max_size 16MB
  }
  reverse_proxy 127.0.0.1:3000
}
```
Reload Caddy (`sudo systemctl reload caddy`). Notice `/api/*` is rewritten internally by Next.js to the `backend` container, so proxying `127.0.0.1:3000` handles both web pages and API/SSE routes.

### Option B: Nginx + Certbot
```nginx
server {
  server_name ultimate-util.joura.info;
  client_max_body_size 16m;

  location / {
    proxy_pass http://127.0.0.1:3000;
    proxy_http_version 1.1;
    proxy_set_header Host $host;
    proxy_set_header X-Forwarded-Proto $scheme;
    proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
    proxy_set_header Upgrade $http_upgrade;
    proxy_set_header Connection "upgrade";
    proxy_buffering off;
  }
}
```
Run `sudo certbot --nginx -d ultimate-util.joura.info` to enable TLS.

## 5. Google Cloud Console checklist
Under **Google Auth Platform** in Google Cloud Console:
1. **Clients -> Web application**:
   - **Authorized JavaScript origins:** `https://ultimate-util.joura.info` (plus `http://localhost:3000` if testing locally).
   - **Authorized redirect URIs:** `https://ultimate-util.joura.info/api/v1/auth/google/callback` (plus `http://localhost:3000/api/v1/auth/google/callback` if testing locally).
2. **Audience / OAuth consent screen**:
   - Click **Publish App** so any Google user can sign in, or add allowed emails under **Test users** while testing privately.
