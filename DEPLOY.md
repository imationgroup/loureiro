# Despliegue de loureirosoluciones.es en el VPS

Mismo flujo que **imationgroup/web**: cada push a `main` dispara
`.github/workflows/deploy.yml`, que se conecta por SSH al VPS y ejecuta
`scripts/deploy.sh`. Nginx sirve los estáticos **directamente desde el
directorio del repo clonado** y hace proxy al contenedor del API de
contacto para `api.loureirosoluciones.es`.

## Estado actual (3 sep 2026)

**El sitio está en producción en https://loureirosoluciones.es.**

Hecho y verificado:

- [x] Repo clonado en `~/apps/loureiro` por SSH con deploy key de solo lectura
- [x] Contenedor `loureiro-contact` en `127.0.0.1:8005`
- [x] Registros `A` de apex, `www` y `api` → `76.13.56.232` (Cloudflare, **DNS only**)
- [x] Vhosts de Nginx activos y certificados Let's Encrypt emitidos para los tres
      nombres (renovación automática; caducan el 2026-12-02)
- [x] `http` redirige a `https` con 301
- [x] Rutas sensibles devuelven 404: `/.env`, `/backend/…`, `/scripts/…`, `/DEPLOY.md`,
      `/docker-compose.yml`, `/.git/config`
- [x] CORS correcto: el preflight desde `loureirosoluciones.es` y desde `www` responde
      200 con `access-control-allow-origin`; un origen ajeno recibe 400

Pendiente:

- [ ] Secretos `VPS_HOST` / `VPS_USER` / `VPS_SSH_KEY` en GitHub Actions — **sin ellos
      el deploy automático falla** y hay que desplegar a mano con `bash scripts/deploy.sh`
- [ ] Registros `MX` del dominio: `contacto@loureirosoluciones.es` todavía no existe
- [ ] Credenciales SMTP reales en `~/apps/loureiro/.env`. Mientras `SMTP_HOST` esté
      vacío, `/api/contact` devuelve 502 a propósito y el formulario cae al `mailto:`
- [ ] Datos registrales en `aviso-legal.html` y `privacidad.html`

## ⚠️ El `.env` del VPS no se actualiza solo

`.env` está en `.gitignore`, así que **`git reset --hard` no lo toca**. Si cambias en el
repo el dominio, el correo o los orígenes permitidos, tienes que editarlo también a mano
en el VPS.

Ya pasó una vez: al corregir el dominio de `.com` a `.es`, el `.env` se quedó con los
`ALLOWED_ORIGINS` viejos y el preflight de CORS empezó a devolver 400, lo que habría
roto el formulario en el navegador sin dar ninguna pista en la web. Tras editarlo:

```bash
cd ~/apps/loureiro && docker compose up -d --force-recreate
```

## Componentes en el VPS

| Servicio | Subdominio | Origen |
| --- | --- | --- |
| Web estática | `loureirosoluciones.es` (+ `www`) | Nginx → `/home/deploy/apps/loureiro` |
| API de contacto | `api.loureirosoluciones.es` | Nginx → `127.0.0.1:8005` (contenedor `loureiro-contact`) |

> El puerto **8005** se eligió porque 8000–8004 ya estaban ocupados por los
> otros proyectos del VPS. Si añades más servicios, comprueba antes con
> `ss -ltnp | grep 127.0.0.1`.

## Setup inicial (UNA sola vez)

### 1. Secretos en GitHub

`Settings → Secrets and variables → Actions` del repo:

| Secret | Valor |
| --- | --- |
| `VPS_HOST` | `76.13.56.232` |
| `VPS_USER` | `deploy` |
| `VPS_SSH_KEY` | clave privada con acceso al usuario `deploy` |
| `VPS_PORT` | (opcional) `22` |

Se puede reutilizar la misma clave que ya usa `imationgroup/web`, o generar
una específica en el VPS:

```bash
ssh-keygen -t ed25519 -C "github-actions-loureiro" -f ~/.ssh/gha_loureiro -N ""
cat ~/.ssh/gha_loureiro.pub >> ~/.ssh/authorized_keys
chmod 600 ~/.ssh/authorized_keys
cat ~/.ssh/gha_loureiro        # ← el bloque entero (BEGIN..END) va al secret
```

### 2. Clonar el repo en el VPS — vía SSH, no HTTPS

> **Ojo.** GitHub **rechaza las operaciones git anónimas por HTTPS desde la IP
> de este VPS**: el `GET /info/refs` responde 200, pero el `POST
> /git-upload-pack` devuelve `401` con `www-authenticate: Basic realm="GitHub"`.
> Por eso `git clone https://…` falla con *«could not read Username»* aunque el
> repo sea público. Afecta a todos los repos del servidor, no solo a este.
>
> La solución que ya usaban `autolinked` y `repartirpancamilo` en esta máquina:
> una **clave de despliegue SSH por repo**, con un alias en `~/.ssh/config`.

**Ya está hecho** para este repo. Quedó configurado así:

```bash
# En el VPS, como deploy:
ssh-keygen -t ed25519 -C "deploy-key-loureiro-vps" -f ~/.ssh/github_loureiro -N ""

cat >> ~/.ssh/config <<'CFG'

Host github-loureiro
  HostName github.com
  User git
  IdentityFile ~/.ssh/github_loureiro
  IdentitiesOnly yes
CFG
```

Y la clave **pública** se dio de alta como deploy key de solo lectura en
`Settings → Deploy keys` del repo (título «VPS deploy (read-only)»).

Con eso, el clonado:

```bash
mkdir -p ~/apps && cd ~/apps
git clone github-loureiro:imationgroup/loureiro.git loureiro
cd loureiro
cp .env.example .env
nano .env   # rellena SMTP_* y SUPPORT_EMAIL
```

`scripts/deploy.sh` hace `git fetch origin` sobre ese mismo remoto SSH, así que
los despliegues siguientes no necesitan nada más.

### 3. Nginx

#### Vhost del sitio estático

`/etc/nginx/sites-available/loureirosoluciones.es`

```nginx
server {
    listen 80;
    listen [::]:80;
    server_name loureirosoluciones.es www.loureirosoluciones.es;

    root /home/deploy/apps/loureiro;
    index index.html;

    # Bloquea archivos del repo que NO deben servirse por HTTP
    location ~ /\.git/ { deny all; return 404; }
    location = /.gitignore { deny all; return 404; }
    location ~ ^/(backend|scripts|\.github)/ { deny all; return 404; }
    location ~ /\.env { deny all; return 404; }
    location ~ \.(md|sh|yml|yaml|Dockerfile)$ { deny all; return 404; }

    location / {
        try_files $uri $uri/ =404;
    }

    location ~* \.(?:css|js|woff2|svg|png|jpg|jpeg|webp|ico)$ {
        expires 30d;
        add_header Cache-Control "public, max-age=2592000, immutable";
    }
}
```

```bash
sudo ln -s /etc/nginx/sites-available/loureirosoluciones.es /etc/nginx/sites-enabled/
sudo nginx -t && sudo systemctl reload nginx
sudo certbot --nginx -d loureirosoluciones.es -d www.loureirosoluciones.es
```

`www` tiene que llevar a la dirección principal. Se añade una vez, con certbot ya
pasado (deja copia `.bak`, y si la configuración no es válida no recarga):

```bash
sudo sed -i.bak '/server_name .*www\.loureirosoluciones\.es/a\    if ($host = www.loureirosoluciones.es) { return 301 https://loureirosoluciones.es$request_uri; }' /etc/nginx/sites-available/loureirosoluciones.es
sudo nginx -t && sudo systemctl reload nginx
```

> **Permisos**: Nginx (`www-data`) tiene que poder leer el directorio:
> ```bash
> sudo chmod o+x /home/deploy /home/deploy/apps
> chmod -R o+rX /home/deploy/apps/loureiro
> ```

#### Vhost del API de contacto

`/etc/nginx/sites-available/api.loureirosoluciones.es`

```nginx
server {
    listen 80;
    listen [::]:80;
    server_name api.loureirosoluciones.es;

    location / {
        proxy_pass http://127.0.0.1:8005;
        proxy_set_header Host $host;
        proxy_set_header X-Real-IP $remote_addr;
        proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto $scheme;
        proxy_read_timeout 30s;
    }
}
```

```bash
sudo ln -s /etc/nginx/sites-available/api.loureirosoluciones.es /etc/nginx/sites-enabled/
sudo nginx -t && sudo systemctl reload nginx
sudo certbot --nginx -d api.loureirosoluciones.es
```

### 4. DNS

En el panel del registrador del dominio:

| Tipo | Nombre | Valor |
| --- | --- | --- |
| `A` | `loureirosoluciones.es` | `76.13.56.232` |
| `A` | `www` | `76.13.56.232` |
| `A` | `api` | `76.13.56.232` |

Certbot no puede emitir los certificados hasta que el DNS resuelva, así que
este paso va **antes** de los `certbot` de arriba.

> **Nginx y certbot necesitan root.** El usuario `deploy` no tiene sudo sin
> contraseña, así que estos dos pasos hay que hacerlos con una sesión root.

### 5. Primer deploy

Push a `main`, o **Actions → Deploy to VPS → Run workflow**. Después:

```bash
curl -I https://loureirosoluciones.es
curl https://api.loureirosoluciones.es/api/health
```

El `health` devuelve `{"status":"ok","smtp_configured":true}` cuando el
`.env` tiene `SMTP_HOST`. Si sale `false`, el formulario caerá al mailto de
respaldo en vez de enviar correo.

## Despliegues siguientes

Cada `git push` a `main` lanza el workflow automáticamente.

## Novedades automáticas en el Perfil de Empresa de Google

Google **denegó** el acceso a las Business Profile APIs (septiembre de 2026), así
que la publicación no se hace desde aquí, sino con un conector que sí tiene ese
acceso aprobado. La cadena queda así:

```
post nuevo  →  despliegue  →  feed.xml  →  Make  →  novedad en Google
```

### Lo que hace este repo

`scripts/generar-feed.py` regenera **`/feed.xml`** en cada despliegue, con los
posts del blog ordenados por fecha: título, descripción, enlace, categoría,
imagen de compartir (`enclosure`) y la fecha del primer commit de cada post.
Nadie tiene que acordarse de nada.

### Lo que hay que montar una vez, en Make

1. Cuenta en **make.com** (la capa gratuita sobra: son unas pocas operaciones al
   mes).
2. Escenario nuevo con dos módulos:
   - **RSS › Watch RSS feed items**, con la URL `https://loureirosoluciones.es/feed.xml`.
     Frecuencia: cada 15 minutos o cada hora, da igual.
   - **Google My Business › Create a Post**, conectando la cuenta de Google que
     gestiona el perfil y eligiendo la ubicación de Loureiro Soluciones.
3. Mapeo de campos en el segundo módulo:

   | Campo en Make | Qué se pone |
   | --- | --- |
   | Summary (texto) | `Title` + salto de línea + `Description` |
   | Media / Photo URL | el `enclosure` del item |
   | Call to action | *Learn more* |
   | CTA URL | `Link` del item |

4. Dale a **Run once** con un post ya publicado para ver cómo queda, borra esa
   novedad de prueba desde la app de Google y activa el escenario.

Al activarlo, Make marca como vistos los items que ya hay, así que **no
republica el blog entero**.

### Republicar un post cuando quieras

Las novedades de Google envejecen y dejan de verse, así que de vez en cuando
interesa relanzar un artículo que ya está en el blog:

```bash
python scripts/destacar-post.py placas      # un trozo del nombre basta
python scripts/destacar-post.py --lista     # qué se ha relanzado y cuándo
```

Lo apunta en `blog/novedades.json` y regenera el feed: ese post pasa a ser el
primero, con la fecha de hoy y otro identificador, así que Make lo ve como algo
nuevo y publica la novedad. Commitea y despliega como siempre.

### Si algún día Google aprueba el acceso

`scripts/novedades-google.py` está listo y el despliegue ya lo llama **solo si**
hay `GOOGLE_REFRESH_TOKEN` en el `.env`. Entonces:

1. Credenciales OAuth de «app de escritorio» en Google Cloud, con las APIs
   *My Business Account Management*, *Business Information* y *Google My Business*
   activadas.
2. `python scripts/novedades-google.py --autorizar` desde el ordenador de casa,
   que imprime el `GOOGLE_REFRESH_TOKEN`.
3. `python scripts/novedades-google.py --ubicaciones` para saber qué poner en
   `GOOGLE_UBICACION`.
4. Al `.env` del VPS: `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`,
   `GOOGLE_REFRESH_TOKEN` y `GOOGLE_UBICACION`.
5. `python3 scripts/novedades-google.py --sembrar` una vez, y desactivar el
   escenario de Make para no publicar dos veces lo mismo.

Órdenes útiles: `--nuevos --probar` (ver qué publicaría), `--reciclar`
(republicar la más antigua) y `GOOGLE_NOVEDADES=0` en el `.env` para apagarlo.

## Rollback

```bash
ssh deploy@76.13.56.232
cd ~/apps/loureiro
git log --oneline -10
git reset --hard <COMMIT_HASH>
docker compose up -d --build   # solo si afecta al backend
```

## Subcategorías y visitas del blog

Una subcategoría es una carpeta dentro de la categoría. Se crea con:

    python scripts/nueva-subcategoria.py albanileria tratamiento-de-humedades "Tratamiento de humedades" "Descripción corta."

El guion hace la página y el apartado «Subcategorías» (portada, categoría y hermanas). Los posts van dentro de su carpeta y su
tarjeta en la subcategoría, la categoría y `/blog/`. Después, como siempre,
`scripts/generar-sitemap.py`.

Las visitas que enseña Panel → Blog las manda `assets/js/medicion.js` a
`POST /api/blog/visita` y las guarda `backend/app/blog.py` como totales por
día, sin cookies ni IP. Si cambia lo que se cuenta, hay que cambiar también el
apartado 8 de `/privacidad.html`.
