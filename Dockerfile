FROM node:24-alpine
WORKDIR /app
COPY package*.json ./
COPY client/package*.json ./client/
RUN npm install && npm --prefix client install
COPY . .
RUN npm run build
EXPOSE 3001
CMD ["npm", "start"]
