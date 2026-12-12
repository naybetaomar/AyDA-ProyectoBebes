# Etapa 1: compila frontend/src/main.ts -> dist/main.js (frontend/dist no se sube al repositorio)
FROM node:22-alpine AS build
WORKDIR /build
RUN npm install --no-audit --no-fund --global typescript@5.6.3
COPY frontend/tsconfig.json ./tsconfig.json
COPY frontend/src ./src
RUN tsc -p tsconfig.json

# Etapa 2: servidor web
FROM nginx:1.27-alpine
COPY nginx/00-nginx.conf /etc/nginx/conf.d/default.conf
COPY frontend/index.html /usr/share/nginx/html/index.html
COPY frontend/styles.css /usr/share/nginx/html/styles.css
COPY frontend/favicon.svg /usr/share/nginx/html/favicon.svg
COPY frontend/mascota.png /usr/share/nginx/html/mascota.png
COPY frontend/mascota_cara.png /usr/share/nginx/html/mascota_cara.png
COPY --from=build /build/dist/main.js /usr/share/nginx/html/main.js
CMD ["nginx", "-g", "daemon off;"]
