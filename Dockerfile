FROM node:22-alpine
WORKDIR /app
COPY server.mjs ics.mjs index.html ./
RUN mkdir data && chown node:node data
USER node
VOLUME /app/data
EXPOSE 8090
CMD ["node", "server.mjs"]
