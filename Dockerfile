FROM node:20-slim

WORKDIR /app

# git e necessario: o Baileys instala libsignal a partir do GitHub.
RUN apt-get update \
  && apt-get install -y --no-install-recommends git ca-certificates \
  && rm -rf /var/lib/apt/lists/*

# Forca HTTPS no lugar de SSH. Variaveis GIT_CONFIG_* sao lidas pelo git em
# toda invocacao (inclusive a que o npm spawna), independente de gitconfig.
ENV GIT_CONFIG_COUNT=3 \
  GIT_CONFIG_KEY_0=url.https://github.com/.insteadOf \
  GIT_CONFIG_VALUE_0=ssh://git@github.com/ \
  GIT_CONFIG_KEY_1=url.https://github.com/.insteadOf \
  GIT_CONFIG_VALUE_1=git+ssh://git@github.com/ \
  GIT_CONFIG_KEY_2=url.https://github.com/.insteadOf \
  GIT_CONFIG_VALUE_2=git@github.com:

COPY package.json ./
RUN npm config set fetch-retries 5 \
  && npm config set fetch-retry-maxtimeout 120000 \
  && npm config set fetch-timeout 600000 \
  && npm install --omit=dev --no-audit --no-fund

COPY src ./src

# data/ (auth do WhatsApp + estado das conversas) vem de um volume
RUN mkdir -p /app/data

CMD ["node", "src/index.js"]
