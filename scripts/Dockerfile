FROM node:20-alpine

WORKDIR /app

COPY package.json ./
RUN npm install --omit=dev

COPY seed-load.js load-check.js ./scripts/

CMD ["node", "scripts/seed-load.js"]
