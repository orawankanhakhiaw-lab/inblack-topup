# ---- build stage: คอมไพล์ TypeScript -> JavaScript ----
FROM node:22-alpine AS build
WORKDIR /app
COPY package.json package-lock*.json ./
RUN npm install
COPY tsconfig.json ./
COPY src ./src
RUN npm run build

# ---- run stage: เอาเฉพาะของที่ต้องใช้รันจริง ----
FROM node:22-alpine
WORKDIR /app
ENV NODE_ENV=production
COPY package.json package-lock*.json ./
RUN npm install --omit=dev
COPY --from=build /app/dist ./dist
COPY migrations ./migrations
COPY seed ./seed
USER node
CMD ["node", "dist/server.js"]
