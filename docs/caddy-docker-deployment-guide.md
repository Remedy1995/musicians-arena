# Beginner's Guide: Deploying Django with Caddy and Docker Compose

This guide explains how to deploy the Musician's Arena backend and its supporting services on one Ubuntu VPS using Docker Compose and Caddy.

It is written for someone who is comfortable copying commands but is still learning how servers, containers, reverse proxies, and HTTPS fit together.

> **Safety note:** This guide intentionally uses documentation-only placeholders. Replace every `example.com`, `203.0.113.10`, `YOUR_GITHUB_OWNER`, `YOUR_REPOSITORY`, password, secret, API key, and bucket value with your private values before running commands. Never publish production credentials.

The deployment includes:

- Django REST API and Django Channels WebSockets served by Daphne
- PostgreSQL for persistent application data
- Redis for Channels and Celery
- Celery worker for background notifications and tasks
- Expo web build served by Nginx inside a container
- Caddy as the public HTTPS gateway and reverse proxy
- Docker volumes for database, static files, media, Redis data, and certificates

The relevant repository files are:

- docker-compose.prod.yml
- infra/caddy/Caddyfile
- infra/.env.production.example
- backend/.env.production.example

## 1. The Simple Mental Model

Think of the VPS as one machine running several small applications. Docker keeps those applications separated, while Docker Compose starts and connects them as one stack.

~~~text
Browser or mobile app
        |
        | HTTPS / WSS
        v
Public Internet
        |
        v
Caddy :80 and :443
        |
        +--> web:80       Expo web application
        |
        +--> api:8000     Django + Daphne REST/WebSockets
        |       |
        |       +--------> db:5432       PostgreSQL
        |       |
        |       +--------> redis:6379    Redis
        |
        +--> /static      Static files served by Caddy
        +--> /media       Media files served by Caddy
~~~

The important rule is that only Caddy is public. PostgreSQL, Redis, Django, and the web container stay inside the Docker network or bind only to localhost.

## 2. What Caddy Does

Caddy is the public front door of the application. It performs the same broad job as Nginx when Nginx is used as a reverse proxy, but it has automatic HTTPS built in.

Caddy handles:

1. Listening on ports 80 and 443.
2. Obtaining and renewing Let's Encrypt certificates.
3. Routing each domain to the correct internal service.
4. Serving static and media files.
5. Compressing responses with gzip and zstd.
6. Passing WebSocket connections through to Daphne.

The current routing is:

~~~text
https://app.example.com       -> web:80
https://api.example.com       -> api:8000
https://api.example.com/static/* -> Caddy static volume
https://api.example.com/media/*  -> Caddy media volume
~~~

Caddy does not run Django. It forwards public requests to the correct container.

## 3. Caddy Compared With Nginx

Both Caddy and Nginx can be reverse proxies.

| Concern | Caddy | Nginx |
| --- | --- | --- |
| Reverse proxy | Yes | Yes |
| Automatic HTTPS | Built in | Usually configured with Certbot |
| WebSocket proxying | Works automatically with reverse_proxy | Often needs explicit upgrade headers |
| Configuration style | Short Caddyfile | Longer server blocks |
| Certificate renewal | Built in | Separate Certbot setup |
| Container use | Runs as a Compose service | Often runs as a host service |

Use one public gateway per IP address. Do not let Nginx and Caddy both bind host ports 80 and 443.

They can coexist safely when Nginx listens on an internal port such as 8081 and Caddy proxies to it:

~~~text
Caddy :443 -> host.docker.internal:8081 -> Nginx -> Next.js :3002
~~~

That is how the existing Shirley Trading site can remain available while Caddy serves Musician's Arena.

## 4. Before You Begin

You need:

- An Ubuntu VPS with a public IPv4 address
- A domain name, for example app.example.com
- Permission to create DNS records
- A GitHub repository containing this project
- An email address for certificate registration
- At least 2 GB RAM for a small test deployment
- Enough disk space for Docker images, logs, database data, and media

A 2 GB VPS is suitable for MVP testing, not unlimited traffic. Use a larger disk and a stronger backup strategy as traffic grows.

## 5. DNS Setup

Create these DNS records before starting Caddy:

| Type | Name | Value |
| --- | --- | --- |
| A | @ | Your VPS public IP |
| A | api | Your VPS public IP |
| CNAME | www | app.example.com, optional |

Verify DNS from your Mac:

~~~bash
dig +short app.example.com
dig +short api.example.com
~~~

Both should return the VPS public IP. Caddy cannot obtain a public certificate if the domain points somewhere else.

The server must allow inbound TCP traffic on:

- Port 22 for SSH
- Port 80 for HTTP and certificate challenges
- Port 443 for HTTPS and WebSockets

## 6. Prepare Ubuntu and Docker

Connect as root for the initial setup:

~~~bash
ssh root@203.0.113.10
~~~

Update Ubuntu and install basic tools:

~~~bash
apt update
apt upgrade -y
apt install -y ca-certificates curl git ufw nano openssl
~~~

Install Docker Engine and the modern Compose plugin from Docker's official repository:

~~~bash
install -m 0755 -d /etc/apt/keyrings
curl -fsSL https://download.docker.com/linux/ubuntu/gpg \
  -o /etc/apt/keyrings/docker.asc
chmod a+r /etc/apt/keyrings/docker.asc

. /etc/os-release
CODENAME="$VERSION_CODENAME"
echo "deb [arch=$(dpkg --print-architecture) signed-by=/etc/apt/keyrings/docker.asc] https://download.docker.com/linux/ubuntu $CODENAME stable" \
  | tee /etc/apt/sources.list.d/docker.list > /dev/null

apt update
apt install -y docker-ce docker-ce-cli containerd.io \
  docker-buildx-plugin docker-compose-plugin
systemctl enable --now docker
~~~

Verify both commands:

~~~bash
docker --version
docker compose version
~~~

The Compose command must be docker compose with a space and should report Compose v2. If it reports unknown flag: --profile, fix the Docker installation before continuing.

Create a non-root deployment user:

~~~bash
adduser deploy
usermod -aG sudo deploy
usermod -aG docker deploy
install -d -o deploy -g deploy /opt/musicians-arena
~~~

If root uses an SSH key, copy it for the deployment user:

~~~bash
install -d -m 700 -o deploy -g deploy /home/deploy/.ssh
cp /root/.ssh/authorized_keys /home/deploy/.ssh/authorized_keys
chown deploy:deploy /home/deploy/.ssh/authorized_keys
chmod 600 /home/deploy/.ssh/authorized_keys
~~~

Open a new SSH session as deploy so the Docker group is loaded:

~~~bash
exit
ssh deploy@203.0.113.10
docker info
~~~

Do not disable root login or password login until key-based login as deploy has been tested in a second terminal.

## 7. Configure the Firewall

Only SSH and the public gateway should be reachable from the internet:

~~~bash
sudo ufw allow OpenSSH
sudo ufw allow 80/tcp
sudo ufw allow 443/tcp
sudo ufw --force enable
sudo ufw status verbose
~~~

Do not open these ports publicly:

~~~text
5432  PostgreSQL
6379  Redis
8000  Django/Daphne
8080  Expo web container
~~~

Also check the Hetzner Cloud Firewall if one is attached. It is separate from UFW, so both firewalls must allow ports 22, 80, and 443.

Before starting Caddy, check whether another process already owns ports 80 or 443:

~~~bash
sudo ss -tulpn | grep -E ':80|:443' || true
~~~

If host Nginx is already using those ports, stop or reconfigure it before starting Caddy. Do not use kill -9 as the first response to a port conflict.

## 8. Clone the Application

As the deploy user:

~~~bash
cd /opt
git clone https://github.com/YOUR_GITHUB_OWNER/YOUR_REPOSITORY.git musicians-arena
cd /opt/musicians-arena
~~~

For a server that already has the repository:

~~~bash
cd /opt/musicians-arena
git fetch origin
git pull --ff-only origin main
~~~

The server should deploy a known branch, normally main. Do not make application edits directly on the VPS.

## 9. Create the Environment Files

Copy the templates into private files:

~~~bash
cd /opt/musicians-arena
cp backend/.env.production.example backend/.env
cp infra/.env.production.example infra/.env.production
chmod 600 backend/.env infra/.env.production
~~~

Generate a Django secret:

~~~bash
python3 -c 'import secrets; print(secrets.token_urlsafe(64))'
~~~

Edit the Django environment:

~~~bash
nano backend/.env
~~~

At minimum, configure these values:

~~~dotenv
DJANGO_ENV=production
DJANGO_DEBUG=False
DJANGO_SECRET_KEY=replace-with-a-long-random-secret
DJANGO_ALLOWED_HOSTS=api.example.com,localhost,127.0.0.1
DJANGO_CSRF_TRUSTED_ORIGINS=https://api.example.com,https://app.example.com
DJANGO_CORS_ALLOWED_ORIGINS=https://app.example.com,https://www.app.example.com
DJANGO_CORS_ALLOW_ALL_ORIGINS=False
DJANGO_TIME_ZONE=Africa/Accra
DJANGO_USE_X_FORWARDED_HOST=True
DJANGO_USE_X_FORWARDED_PORT=True
DJANGO_SESSION_COOKIE_SECURE=True
DJANGO_CSRF_COOKIE_SECURE=True
DJANGO_SECURE_SSL_REDIRECT=True

DB_ENGINE=django.db.backends.postgresql
DB_NAME=musicians_arena
DB_USER=musicians_arena
DB_PASSWORD=use-a-strong-database-password
DB_HOST=db
DB_PORT=5432
DB_CONN_MAX_AGE=60

POSTGRES_DB=musicians_arena
POSTGRES_USER=musicians_arena
POSTGRES_PASSWORD=use-the-same-database-password

REDIS_URL=redis://redis:6379/0
CHANNELS_USE_REDIS=True
CELERY_BROKER_URL=redis://redis:6379/0
CELERY_RESULT_BACKEND=redis://redis:6379/0
CELERY_TASK_ALWAYS_EAGER=False
~~~

DB_PASSWORD and POSTGRES_PASSWORD must match when a new database volume is initialized. On an existing PostgreSQL volume, changing POSTGRES_PASSWORD does not change the database user's existing password.

Edit the Compose environment:

~~~bash
nano infra/.env.production
~~~

Set the public domains and internal build values:

~~~dotenv
APP_DOMAIN=api.example.com
WEB_DOMAIN=app.example.com
ACME_EMAIL=admin@example.com
API_PORT=8000
WEB_PORT=8080
EXPO_PUBLIC_API_BASE_URL=https://api.example.com/api/v1
EXPO_PUBLIC_WS_BASE_URL=wss://api.example.com
~~~

The API and web ports are bound to localhost by the production Compose file. Caddy is the only service that publishes ports 80 and 443.

Keep the files private:

~~~bash
chown deploy:deploy backend/.env infra/.env.production
chmod 600 backend/.env infra/.env.production
~~~

Never commit these files or paste secret values into a public issue, chat, or Git repository.

## 10. Understand the Production Compose File

docker-compose.prod.yml defines the whole infrastructure in one place.

### PostgreSQL: db

PostgreSQL stores users, profiles, gigs, bookings, messages, notifications, and payments. The named volume postgres_data keeps the database when the container is recreated.

### Redis: redis

Redis supports WebSocket channel layers and Celery. The production service enables append-only persistence through a named volume.

### API: api

The API image waits for PostgreSQL and Redis, applies migrations, collects static files, and starts Daphne:

~~~text
0.0.0.0:8000 config.asgi:application
~~~

Daphne serves both REST and WebSocket traffic. Caddy does not need a separate WebSocket server.

### Worker: worker

The worker runs:

~~~text
celery -A config worker -l info
~~~

It consumes background notification tasks from Redis.

### Web: web

The web image builds the Expo web export and serves it through Nginx inside the container. Host Nginx is not required for this service.

### Caddy: caddy

Caddy publishes ports 80 and 443, loads the repository Caddyfile, and stores certificates in caddy_data and caddy_config.

## 11. Validate Before Starting

Render the Compose configuration:

~~~bash
cd /opt/musicians-arena
docker compose --profile gateway \
  --env-file infra/.env.production \
  -f docker-compose.prod.yml config > /tmp/musicians-arena-compose.yml
~~~

Do not share that rendered file because it can contain environment values.

Validate the Caddyfile after the Caddy image is available:

~~~bash
docker compose --profile gateway \
  --env-file infra/.env.production \
  -f docker-compose.prod.yml run --rm caddy \
  caddy validate --config /etc/caddy/Caddyfile --adapter caddyfile
~~~

If you do not use Shirley Trading on this server, remove its Caddy block before starting Caddy. Otherwise Caddy will also expect those domains to resolve to this server.

## 12. Start the Stack

Start all services and build the application images:

~~~bash
cd /opt/musicians-arena
docker compose --profile gateway \
  --env-file infra/.env.production \
  -f docker-compose.prod.yml up -d --build
~~~

Check the service state:

~~~bash
docker compose --profile gateway \
  --env-file infra/.env.production \
  -f docker-compose.prod.yml ps
~~~

A healthy deployment should show db and redis as healthy, api as healthy, and worker, web, and caddy as running.

View logs when a service is not healthy:

~~~bash
docker compose --profile gateway \
  --env-file infra/.env.production \
  -f docker-compose.prod.yml logs --tail=150 api

docker compose --profile gateway \
  --env-file infra/.env.production \
  -f docker-compose.prod.yml logs --tail=150 db

docker compose --profile gateway \
  --env-file infra/.env.production \
  -f docker-compose.prod.yml logs --tail=150 worker

docker compose --profile gateway \
  --env-file infra/.env.production \
  -f docker-compose.prod.yml logs --tail=150 caddy
~~~

## 13. Verify the Public Services

Test the API health endpoint:

~~~bash
curl -i https://api.example.com/api/v1/health/
~~~

Expected response:

~~~json
{"status":"ok","service":"musicians-arena-api"}
~~~

Test the web application:

~~~bash
curl -I https://app.example.com
~~~

Open API documentation:

~~~text
https://api.example.com/api/v1/docs/swagger/
~~~

The WebSocket endpoint is:

~~~text
wss://api.example.com/ws/
~~~

Test WebSockets through the mobile app or inspect Daphne logs while opening a conversation:

~~~bash
docker compose --env-file infra/.env.production \
  -f docker-compose.prod.yml logs -f api
~~~

## 14. How the Caddyfile Works

The repository Caddyfile uses environment placeholders:

~~~caddyfile
{$WEB_DOMAIN} {
    encode zstd gzip
    reverse_proxy web:80
}

{$APP_DOMAIN} {
    encode zstd gzip

    handle_path /static/* {
        root * /srv/static
        file_server
    }

    handle_path /media/* {
        root * /srv/media
        file_server
    }

    reverse_proxy api:8000
}
~~~

Inside the Docker network, web and api are service names. Docker's internal DNS resolves web to the web container and api to the API container.

The handle_path directive removes the matching prefix before serving files. Caddy receives /static/admin.css, maps it to the mounted static directory, and serves the file.

The reverse_proxy api:8000 rule forwards normal HTTP requests and WebSocket upgrades. No separate WebSocket proxy block is required for Daphne.

## 15. Keeping Nginx and Caddy Together

Use this arrangement when another application already runs on host Nginx:

~~~text
Public 443
   |
   v
Caddy container
   |
   +--> Musician's Arena API container
   +--> Musician's Arena web container
   +--> host.docker.internal:8081
             |
             v
          Host Nginx
             |
             v
          Next.js :3002
~~~

Nginx should listen on 8081, not 80 or 443:

~~~nginx
server {
    listen 0.0.0.0:8081;
    server_name legacy.example.com www.legacy.example.com;

    location / {
        proxy_pass http://127.0.0.1:3002;
        proxy_http_version 1.1;
        proxy_set_header Host $host;
        proxy_set_header X-Real-IP $remote_addr;
        proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto $scheme;
    }
}
~~~

Validate Nginx before restarting it:

~~~bash
sudo nginx -t
sudo systemctl restart nginx
curl -I http://127.0.0.1:8081
~~~

The Caddy container includes host.docker.internal:host-gateway, which lets it reach the host's internal Nginx port.

## 16. Deploying a Code Update

Pull the intended commit:

~~~bash
cd /opt/musicians-arena
git fetch origin
git pull --ff-only origin main
git log -1 --oneline
~~~

Rebuild and recreate application services:

~~~bash
docker compose --profile gateway \
  --env-file infra/.env.production \
  -f docker-compose.prod.yml up -d --build api worker web
~~~

If the Caddyfile changed, recreate Caddy too:

~~~bash
docker compose --profile gateway \
  --env-file infra/.env.production \
  -f docker-compose.prod.yml up -d caddy
~~~

Verify:

~~~bash
docker compose --profile gateway \
  --env-file infra/.env.production \
  -f docker-compose.prod.yml ps

curl -fsS https://api.example.com/api/v1/health/
~~~

Environment changes require container recreation:

~~~bash
docker compose --profile gateway \
  --env-file infra/.env.production \
  -f docker-compose.prod.yml up -d --force-recreate api worker caddy
~~~

The API entrypoint runs migrations during startup. Inspect the API logs after a migration:

~~~bash
docker compose --env-file infra/.env.production \
  -f docker-compose.prod.yml logs --tail=120 api
~~~

## 17. Safe Rollback

Identify a known-good commit:

~~~bash
git log --oneline --decorate -10
~~~

Check it out and rebuild:

~~~bash
git checkout KNOWN_GOOD_COMMIT
docker compose --profile gateway \
  --env-file infra/.env.production \
  -f docker-compose.prod.yml up -d --build api worker web
~~~

Do not delete database volumes during a rollback. Database migrations may require a deliberate forward migration or a tested backup restore.

## 18. Backups

Create a PostgreSQL dump before risky deployments or migrations:

~~~bash
cd /opt/musicians-arena
mkdir -p backups
chmod 700 backups

docker compose --env-file infra/.env.production \
  -f docker-compose.prod.yml exec -T db \
  sh -c 'pg_dump -U "$POSTGRES_USER" "$POSTGRES_DB"' \
  > "backups/musicians_arena_$(date +%Y%m%d_%H%M%S).sql"
~~~

Check the dump:

~~~bash
ls -lh backups
head -5 backups/*.sql
~~~

Copy backups off the VPS. A backup stored only on the same disk does not protect you from disk failure or server loss.

For media, prefer Hetzner Object Storage or another S3-compatible provider rather than filling the VPS disk with videos and images.

## 19. Disk Space and Docker Maintenance

Check disk usage regularly:

~~~bash
df -h /
docker system df -v
du -xhd1 /root /var /opt 2>/dev/null | sort -h
~~~

Large AI model downloads commonly appear in:

~~~text
/root/.cache/huggingface
/root/.cache/torch
/root/.ollama/models
~~~

Unused Docker images and stopped containers can be removed without deleting volumes:

~~~bash
docker system prune -af
journalctl --vacuum-size=200M
apt-get clean
~~~

Never use this in production unless you intentionally want to delete all named volumes:

~~~bash
docker compose down -v
~~~

If PostgreSQL reports No space left on device, stop the restart loop, free disk space, and then start PostgreSQL first:

~~~bash
docker compose --env-file infra/.env.production \
  -f docker-compose.prod.yml stop db worker

df -h /

docker compose --env-file infra/.env.production \
  -f docker-compose.prod.yml up -d db
~~~

Wait for db to become healthy before starting api and worker.

## 20. Common Problems

### unknown flag: --profile

The server has an old Compose installation. Install Docker's docker-compose-plugin and verify:

~~~bash
docker compose version
~~~

### Caddy cannot bind port 80 or 443

Another process owns the port:

~~~bash
ss -tulpn | grep -E ':80|:443'
~~~

Move Nginx to an internal port such as 8081, or stop the other gateway deliberately.

### Caddy cannot obtain a certificate

Check DNS, firewall rules, and port ownership:

~~~bash
dig +short app.example.com
dig +short api.example.com
sudo ufw status verbose

docker compose --profile gateway \
  --env-file infra/.env.production \
  -f docker-compose.prod.yml logs --tail=120 caddy
~~~

### API is healthy but login fails

Check the database and API logs. A health endpoint can return 200 without exercising every database-dependent login path:

~~~bash
docker compose --env-file infra/.env.production \
  -f docker-compose.prod.yml logs --tail=150 db

docker compose --env-file infra/.env.production \
  -f docker-compose.prod.yml logs --tail=150 api
~~~

### No usable temporary directory found

The disk is full:

~~~bash
df -h /
du -xhd1 /root /var /opt 2>/dev/null | sort -h
~~~

Free space before restarting PostgreSQL or rebuilding images.

### Temporary failure in name resolution

This can appear briefly while Docker is recreating services. If it is followed by a successful database connection and the API starts listening, it was a startup retry. If it continues, inspect service and network status:

~~~bash
docker compose --env-file infra/.env.production \
  -f docker-compose.prod.yml ps

docker network ls
~~~

### WebSockets do not connect

Confirm the mobile app uses wss://api.example.com and the Caddyfile points to api:8000:

~~~bash
docker compose --env-file infra/.env.production \
  -f docker-compose.prod.yml logs --tail=150 api

docker compose --profile gateway \
  --env-file infra/.env.production \
  -f docker-compose.prod.yml logs --tail=150 caddy
~~~

### Database keeps restarting

Start with the database logs:

~~~bash
docker compose --env-file infra/.env.production \
  -f docker-compose.prod.yml logs --tail=200 db
~~~

Do not remove postgres_data until a verified backup exists and data loss is explicitly acceptable.

## 21. Production Best Practices

- Use HTTPS and wss:// for shared environments.
- Keep only Caddy ports 80 and 443 public.
- Keep PostgreSQL and Redis private.
- Use a non-root deploy user for application operations.
- Store secrets only in ignored environment files or a secret manager.
- Back up PostgreSQL and copy backups off the VPS.
- Store user media in object storage when the application grows.
- Monitor disk usage because Docker layers, logs, and model caches can fill small VPS disks.
- Use healthchecks and inspect logs before restarting repeatedly.
- Never run docker compose down -v on a production database.
- Pin deliberate image versions and review dependency updates before deploying.
- Separate PostgreSQL onto a managed service or dedicated host before scaling to high traffic.
- Add monitoring, alerting, log rotation, and a tested restore process before calling the system production-ready.

## 22. The Main Commands to Remember

Start or update the complete stack:

~~~bash
docker compose --profile gateway \
  --env-file infra/.env.production \
  -f docker-compose.prod.yml up -d --build
~~~

See service status:

~~~bash
docker compose --profile gateway \
  --env-file infra/.env.production \
  -f docker-compose.prod.yml ps
~~~

Follow API logs:

~~~bash
docker compose --env-file infra/.env.production \
  -f docker-compose.prod.yml logs -f api
~~~

Check the public API:

~~~bash
curl -fsS https://api.example.com/api/v1/health/
~~~

Check the disk:

~~~bash
df -h /
~~~

The safest operational habit is: check ps, check the relevant service logs, check disk space, then make the smallest targeted change.
