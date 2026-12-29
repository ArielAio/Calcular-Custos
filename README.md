# Calcular Custos

Calcular Custos é um PWA simples para organizar o salário do mês.

O objetivo do projeto é permitir que o usuário informe quanto recebeu e veja automaticamente quanto precisa separar para cada gasto importante, como transporte, cartão, gasolina da moto e reserva. Cada item pode ser editado, ativado ou desativado conforme a necessidade do mês. Cada pessoa tem um perfil próprio, sincronizado entre os aparelhos.

## Funcionalidades

- Quanto está livre no mês, com aviso quando o orçamento aperta ou estoura.
- Dois modos, definidos por perfil em `lib/handler.js`: `separar` (lista para dividir o salário uma vez por mês) e `acompanhar` (gastos ao longo do mês).
- Registro rápido de gastos, com barra do que ainda resta em cada categoria.
- Gráfico de pizza mostrando para onde vai o salário.
- Contas e metas para marcar como pagas ou guardadas.
- Virada de mês automática: zera o que foi usado e pausa o que tinha data para acabar e religa o que tinha data para voltar.
- Perfis separados, abertos por uma senha individual.
- Sincronização automática ao abrir o app e a cada 30 segundos com ele aberto, ou na hora pelo botão "Atualizar".
- Edição sem internet, enviada quando a conexão volta.
- Próximas datas, como pagamentos e fechamento de faturas.
- Manifest e service worker para uso como PWA.

## Tecnologias

- HTML
- CSS
- JavaScript
- Service Worker
- Vercel Functions e Vercel Blob (privado)

## Como executar

```sh
npm install
npm run dev
```

O servidor local guarda os dados só em memória. Entre com `ARIEL-TESTE` ou `ELISA-TESTE`.

Depois acesse:

```text
http://localhost:4173/
```

## Como testar

```sh
npm test
```

## Estrutura

```text
.
├── api/budget.js      # rota que lê e grava o perfil
├── lib/               # regras da API e armazenamento
├── scripts/           # servidor local e atualização de perfis
├── app.js
├── budget.js          # cálculos, formato dos dados e junção de edições
├── index.html
├── manifest.webmanifest
├── styles.css
├── sw.js
├── icons/
└── test/
```

## Atualizar um perfil pelo computador

```sh
node scripts/perfil.mjs ler ariel ariel.perfil.json
node scripts/perfil.mjs salvar ariel ariel.perfil.json
```

As senhas ficam em `~/.config/calcular-custos/codigos.json`. Arquivos `*.perfil.json` são ignorados pelo Git. Nunca coloque dados pessoais ou senhas no repositório.

## Deploy

Na Vercel, sem comando de build. O projeto precisa de um Vercel Blob privado conectado (`BLOB_READ_WRITE_TOKEN`) e das variáveis `PROFILE_ARIEL_CODE_HASH` e `PROFILE_ELISA_CODE_HASH`, geradas com `hashCode` de `lib/handler.js`.

## Licença

Este projeto ainda não possui uma licença definida.
