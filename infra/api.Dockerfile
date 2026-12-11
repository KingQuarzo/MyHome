FROM node:22-alpine
ENV NODE_ENV=production
WORKDIR /app
COPY package.json package-lock.json ./
COPY api/package.json ./api/package.json
COPY web/package.json ./web/package.json
RUN npm ci --workspace @myhome/api --include-workspace-root=false
COPY api/src ./api/src
USER node
EXPOSE 3001
CMD ["sh", "-c", "npm run db:setup --workspace @myhome/api && npm run start --workspace @myhome/api"]
