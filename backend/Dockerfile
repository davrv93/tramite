FROM node:20-alpine

RUN apk add --no-cache python3 make g++ sqlite curl
WORKDIR /app

COPY package*.json ./
RUN if [ -f package-lock.json ]; then npm ci --omit=dev --no-audit --no-fund; else npm install --omit=dev --no-audit --no-fund; fi

COPY . .
RUN mkdir -p /data/uploads

EXPOSE 8000
CMD ["node", "server.js"]
