FROM node:22-alpine
WORKDIR /app
COPY database/package*.json ./
RUN --mount=type=cache,target=/root/.npm npm install --omit=dev --ignore-scripts --no-audit --no-fund --prefer-offline --fetch-timeout=30000 --fetch-retries=2
COPY database ./database
# CSV de la demostración (vista previa e importación desde la interfaz)
COPY _assets/demo-emulation.csv ./_assets/demo-emulation.csv
CMD ["npm", "start"]
