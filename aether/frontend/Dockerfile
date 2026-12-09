FROM node:20-slim

WORKDIR /frontend

COPY package.json package-lock.json* ./
RUN npm ci

COPY . .

ENV NEXT_PUBLIC_API_URL=http://localhost:8000
ENV PORT=3000

RUN npm run build \
    && useradd --create-home --shell /bin/bash nextjs \
    && chown -R nextjs:nextjs /frontend

USER nextjs

EXPOSE 3000

HEALTHCHECK --interval=20s --timeout=5s --start-period=20s --retries=3 \
  CMD node -e "fetch('http://127.0.0.1:3000/').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"

CMD ["npm", "run", "start"]
