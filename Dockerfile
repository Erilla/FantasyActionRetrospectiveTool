FROM node:22-slim
WORKDIR /app
COPY package*.json ./
RUN npm ci
COPY . .
RUN npm run build
ENV PORT=3000 DATA_DIR=/data
EXPOSE 3000
# Run node directly (not via npm) so the server itself gets SIGTERM, saves, and exits 0.
CMD ["node", "--import", "tsx", "server/index.ts"]
