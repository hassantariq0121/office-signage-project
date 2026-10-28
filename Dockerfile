FROM node:20-alpine

WORKDIR /app

# Install dependencies first (better layer caching)
COPY package.json ./
RUN npm install --omit=dev

# App source
COPY server.js ./
COPY public ./public

# Content + database live in a mounted volume (see docker-compose.yml)
RUN mkdir -p data/uploads

EXPOSE 8080
CMD ["node", "server.js"]
