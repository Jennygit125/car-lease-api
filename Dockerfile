FROM node:22-alpine

WORKDIR /app

COPY package*.json .npmrc* ./
RUN npm ci

COPY . .

EXPOSE 3000

CMD ["node_modules/.bin/tsx", "src/server.ts"]
