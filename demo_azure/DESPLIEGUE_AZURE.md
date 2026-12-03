# Publicar la demo en Azure for Students

Resultado: la demo accesible para cualquiera en `https://<nombre>.<región>.cloudapp.azure.com`, con HTTPS, un aviso de que es una demostración y los datos restablecidos cada noche.

En el servidor se hace lo mismo que en WSL (Ubuntu y Docker). Cambian tres cosas: delante va **Caddy**, que pone el HTTPS solo; las contraseñas de la base de datos salen de un fichero `.env` que no se sube a git; y la API restablece los datos una vez al día.

## 1. Cuenta

Date de alta en **Azure for Students** (https://azure.microsoft.com/free/students) con el correo de la universidad. No pide tarjeta. Incluye crédito y algunos servicios gratuitos durante 12 meses.

## 2. Crear la máquina virtual

En el portal de Azure: **Máquinas virtuales → Crear → Máquina virtual de Azure**.

| Campo | Valor |
|---|---|
| Grupo de recursos | Nuevo: `turbine-demo` (así luego se borra todo de una vez) |
| Nombre | `turbine-demo` |
| Región | *Spain Central* o *West Europe* |
| Imagen | **Ubuntu Server 24.04 LTS** (x64) |
| Tamaño | **B2ats v2** (2 vCPU, 1 GiB, AMD x64). Entra en los servicios gratuitos de 12 meses (750 h/mes). El B1s se está retirando y no está disponible en todas las regiones. Si eliges el B2pts v2 (también gratuito), es Arm y necesita la imagen Ubuntu **Arm64**. |
| Autenticación | Clave pública SSH. Descarga el `.pem` cuando te lo ofrezca: no se puede volver a bajar. |
| Puertos de entrada | **SSH (22), HTTP (80) y HTTPS (443)** |

Deja el resto por defecto y pulsa **Revisar y crear**.

Después, en el recurso de la **IP pública** de la máquina: **Configuración → Etiqueta de nombre DNS** → `turbine-bebes` (o el nombre que queráis). La dirección final queda como `turbine-bebes.spaincentral.cloudapp.azure.com`.

> Recomendado: en **Redes** de la máquina, limita la regla de SSH (22) a «Mi dirección IP». La web (80/443) sí queda abierta a todo el mundo.

## 3. Entrar y preparar el servidor

Desde WSL, con el `.pem` descargado:

```bash
chmod 600 ~/turbine-demo_key.pem
ssh -i ~/turbine-demo_key.pem azureuser@turbine-bebes.spaincentral.cloudapp.azure.com
```

Ya dentro del servidor, crea 2 GB de memoria de intercambio. Con 1 GiB de memoria, compilar las imágenes puede quedarse corto.

```bash
sudo fallocate -l 2G /swapfile && sudo chmod 600 /swapfile && sudo mkswap /swapfile && sudo swapon /swapfile
echo '/swapfile none swap sw 0 0' | sudo tee -a /etc/fstab
```

Instala Docker, Compose y git:

```bash
sudo apt update && sudo apt install -y docker.io docker-compose-v2 git
sudo usermod -aG docker $USER && exit
```

Vuelve a conectarte por SSH para que se aplique el grupo `docker`.

## 4. Configurar y levantar la demo

```bash
git clone https://github.com/naybetaomar/AyDA-ProyectoBebes.git
cd AyDA-ProyectoBebes/demo_azure
cp deploy/produccion.env.ejemplo .env
nano .env
```

En `.env`, pon la dirección de la máquina en `DOMINIO` y una contraseña aleatoria en `POSTGRES_PASSWORD`. Para generar la contraseña: `openssl rand -hex 24`.

Levanta la demo y carga los datos. Los dos ficheros de Compose se combinan: el normal y el de producción.

```bash
alias turbine='docker compose -f docker-compose.yml -f docker-compose.prod.yml'
turbine up -d --build                    # compila y arranca; Caddy obtiene el certificado HTTPS él solo
turbine exec -T database npm run seed    # carga los datos de demostración
```

Para no repetir el alias cada vez que entres: `echo "alias turbine='docker compose -f docker-compose.yml -f docker-compose.prod.yml'" >> ~/.bashrc`.

Abre `https://<DOMINIO>`: sale el aviso amarillo de demostración y el inicio de sesión. Las cuentas son las de siempre, con la contraseña `demo`.

Los registros se ven con `turbine logs -f --tail=100` (Ctrl+C para salir).

## 5. Actualizar después de cambios en git

```bash
cd ~/AyDA-ProyectoBebes/demo_azure && git pull && turbine up -d --build
```

Los datos se conservan; solo se recompila el código.

## 6. Coste y apagado

- En **Cost Management** del portal se ve cuánto crédito queda.
- Si no la vais a usar durante días, **Detener** la máquina en el portal: deja de consumir horas de cálculo (el disco sigue costando muy poco). Al volver a iniciarla, la demo arranca sola.
- Al acabar el curso, borra el grupo de recursos `turbine-demo` y desaparece todo.

## Lo que conviene saber

- **Cualquiera puede hacerlo todo**, incluso como Superadministradora (borrar, cambiar la configuración, restablecer). Es intencionado para que se pueda probar. Los datos vuelven al estado inicial cada día a la hora de `DEMO_REINICIO_DIARIO` (04:00 por defecto, hora de Madrid), y el aviso lo indica.
- **El bloqueo de cuentas (A-07) también se aplica en público**: si alguien falla la contraseña de Ana 5 veces, la cuenta queda bloqueada 15 minutos para todos. Se resuelve sola, o antes con el reinicio diario.
- PostgreSQL y la API no son accesibles desde fuera: solo se publican los puertos 80 y 443, a través de Caddy.
- Datos siempre ficticios: emisor inventado y clientes «Demo …». El aviso pide no introducir datos reales.
