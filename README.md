# MyHome — administración residencial

MyHome es una aplicación web en español para administrar una unidad residencial. Esta primera entrega es un **MVP funcional**: incluye un portal con perfiles de administrador, contabilidad, residente y seguridad; una API REST; y almacenamiento persistente en PostgreSQL.

## Funcionalidad incluida

- Inicio de sesión por perfil y rutas de API protegidas.
- Edificios y unidades de 1 a 3 habitaciones, con área y cuota mensual.
- Registro, modificación, bloqueo y archivo lógico de residentes. El administrador crea su cuenta de portal al registrarlos.
- Cuentas separadas de contabilidad y seguridad con activación/desactivación por el administrador.
- Registro y consulta de ingresos y gastos; los residentes pueden consultar los gastos comunitarios.
- Creación y seguimiento de PQRS, con respuestas de administración.
- Registro y actualización de multas.
- Inventario básico de zonas comunes y sus estados (disponible, mantenimiento o cerrada).
- Registro de parqueaderos públicos y privados, asignación de espacios privados a unidades y control de estado.
- Resumen financiero, ocupación, solicitudes y zonas en el panel principal.
- PostgreSQL, validación de datos, contraseñas con hash, JWT, limitación de intentos de inicio de sesión y cabeceras de seguridad.

El esquema está preparado para extenderse. El registro de cámaras, vehículos, visitantes y turnos de guardias, reservas de zonas, recaudo/reconciliación automática de cuotas, notificaciones y auditoría de cambios son etapas siguientes; no están implementadas en esta versión.

## Tecnologías

- Frontend: React 18, Vite y CSS adaptable a móvil.
- API: Node.js 22, Express, Zod y JWT.
- Base de datos: PostgreSQL 16.
- Ejecución: Docker Compose (local o servidor) o frontend/API locales con PostgreSQL en Docker.

## Requisitos

- Node.js 22 o superior y npm.
- Docker y Docker Compose v2.
- Para producción: un servidor Linux, un dominio y un proxy HTTPS (por ejemplo, Nginx o Caddy).

## Ejecutar localmente

Desde la raíz del repositorio:

1. Crea la configuración local:

   ```bash
   cp .env.example .env
   ```

2. Edita `.env`. Cambia `POSTGRES_PASSWORD`, `JWT_SECRET` y `ADMIN_PASSWORD`; para desarrollo local, actualiza también la contraseña dentro de `DATABASE_URL` para que coincida con `POSTGRES_PASSWORD`. La contraseña del administrador debe tener al menos 12 caracteres y `JWT_SECRET` al menos 32. Para generar secretos aleatorios puedes usar `openssl rand -hex 32`. Mantén las contraseñas de PostgreSQL en caracteres alfanuméricos para que `DATABASE_URL` no requiera codificación URL.

3. Instala las dependencias e inicia PostgreSQL:

   ```bash
   npm install
   docker compose up -d db
   ```

4. Crea las tablas y la cuenta de administrador inicial:

   ```bash
   npm run db:setup --workspace @myhome/api
   ```

   El esquema se puede volver a aplicar sin borrar datos. La cuenta inicial se crea desde las variables `ADMIN_*` y no se reemplaza si ya existe.

5. Inicia el frontend y la API en modo desarrollo:

   ```bash
   npm run dev
   ```

6. Abre <http://localhost:5173> e inicia sesión con `ADMIN_EMAIL` y `ADMIN_PASSWORD` del `.env`. La API está en <http://localhost:3001/api/health>.

Para apagar PostgreSQL sin borrar la información: `docker compose stop db`. La información se conserva en el volumen `postgres_data`.

## Ejecutar todo con Docker

Con el `.env` configurado como arriba:

```bash
docker compose up --build -d
docker compose ps
docker compose logs -f api
```

La aplicación estará en <http://localhost:8080>. El contenedor de la API espera a que PostgreSQL esté listo, aplica el esquema y crea la cuenta inicial. El frontend enruta `/api` a la API mediante Nginx.

Para detener los servicios preservando la base de datos:

```bash
docker compose down
```

**No uses `docker compose down -v` en un entorno con datos que debas conservar**: también elimina el volumen de PostgreSQL.

## Despliegue productivo

1. Prepara un servidor Linux actualizado con Docker Engine y el plugin Docker Compose. Configura un dominio y un proxy inverso con TLS (HTTPS).
2. Despliega este repositorio en el servidor y crea un `.env` de producción, no el del ejemplo. Usa secretos únicos y fuertes; no subas `.env` al repositorio.
3. Define `WEB_PORT=8080`, configura correo y contraseña administrativa fuertes, y revisa que el servidor no tenga el puerto 5432 expuesto públicamente. En esta configuración, PostgreSQL y la API se publican solo en `127.0.0.1`; el proxy TLS debe reenviar el dominio a `http://127.0.0.1:8080`.
4. Inicia y verifica:

   ```bash
   docker compose up --build -d
   docker compose ps
   curl -fsS http://127.0.0.1:8080/api/health
   ```

5. Configura HTTPS y redirección HTTP→HTTPS en el proxy, restringe el acceso administrativo, habilita actualizaciones de seguridad y monitoriza los logs.
6. Programa respaldos cifrados fuera del servidor y prueba la restauración. Ejemplo manual con cifrado simétrico GPG (te solicitará una frase de paso):

   ```bash
   docker compose exec -T db sh -c 'pg_dump -U "$POSTGRES_USER" "$POSTGRES_DB"' | gpg --symmetric --cipher-algo AES256 --output myhome-backup.sql.gpg
   ```

   Guarda el archivo cifrado y la frase de paso de forma separada. Para restaurar en una base vacía: `gpg --decrypt myhome-backup.sql.gpg | docker compose exec -T db sh -c 'psql -v ON_ERROR_STOP=1 -U "$POSTGRES_USER" "$POSTGRES_DB"'`. Valida el procedimiento antes de usarlo con datos reales.

### Notas de seguridad y operación

- Cambia las credenciales de ejemplo antes de arrancar; no uses las de desarrollo en producción.
- Los tokens duran 8 horas y se mantienen en `sessionStorage`; cerrar la sesión elimina el token del navegador.
- Si la base de datos administrada requiere TLS, configura `DATABASE_SSL=true` y adapta `DATABASE_URL` en `docker-compose.yml` al proveedor. La conexión del Compose incluido usa la red privada de Docker sin TLS.
- Usa HTTPS y un proxy inverso en producción. La imagen web no publica PostgreSQL ni la API directamente a Internet.
- El administrador inicial se crea una sola vez. Cambiar `ADMIN_PASSWORD` en `.env` no restablece una cuenta existente; para rotar credenciales implementa primero un flujo administrativo de cambio de contraseña.
- Revisa y adecúa las políticas de tratamiento de datos personales, retención y acceso a la normativa aplicable en Colombia antes de operar con residentes reales.

## Estructura

```text
api/src/          API REST, autenticación, configuración e inicialización SQL
web/src/          Aplicación React y estilos
infra/            Imágenes Docker y configuración Nginx
docker-compose.yml
```
