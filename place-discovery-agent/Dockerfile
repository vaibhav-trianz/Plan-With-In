FROM node:20-slim AS build
WORKDIR /app
COPY package.json package-lock.json* ./
RUN npm install
COPY tsconfig.json tsconfig.build.json ./
COPY src ./src
RUN npm run build

FROM node:20-slim
WORKDIR /app
ENV NODE_ENV=production
COPY package.json package-lock.json* ./
RUN npm install --omit=dev
COPY --from=build /app/dist ./dist
COPY prompts ./prompts
COPY prisma ./prisma
EXPOSE 8080
CMD ["sh", "-c", "if [ -n \"$DATABASE_URL\" ]; then npx --yes prisma@5.22.0 migrate deploy; fi; node dist/server.js"]
