FROM nginx:1.27-alpine
COPY nginx/00-nginx.conf /etc/nginx/conf.d/default.conf
COPY frontend/index.html /usr/share/nginx/html/index.html
COPY frontend/styles.css /usr/share/nginx/html/styles.css
COPY frontend/favicon.svg /usr/share/nginx/html/favicon.svg
COPY frontend/dist/main.js /usr/share/nginx/html/main.js
CMD ["nginx", "-g", "daemon off;"]
