FROM node:25-alpine
WORKDIR /app
COPY package*.json ./
RUN npm install
COPY . .
# Запускаємо симулятор[cite: 7]
CMD ["npx", "ts-node", "simulators/device-simulator.ts"]