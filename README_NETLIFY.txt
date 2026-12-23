MELODYPRO AI — ADAPTADOR INICIAL PARA NETLIFY

O QUE FOI ADAPTADO
- O Express agora exporta o app e continua funcionando localmente com npm start.
- Foi adicionada uma Netlify Function em netlify/functions/api.mjs.
- netlify.toml publica a pasta public e encaminha /api/* para a função.
- Foi adicionado serverless-http ao package.json.
- As rotas Checkout Pro e Webhook existentes foram preservadas.

IMPORTANTE — NÃO ATIVE PAGAMENTOS REAIS AINDA
Esta é uma adaptação de execução/roteamento, não uma migração completa de armazenamento.
O projeto original grava pedidos, configurações, uploads e arquivos gerados no sistema de arquivos
(data/, private/ e public/demos). Em funções serverless esse armazenamento não é persistente e
pode ser somente leitura. Sessões express-session em memória também não são confiáveis entre
invocações. O FFmpeg/spawn e uploads em disco precisam de tratamento específico no ambiente
serverless. Portanto, não considere o sistema pronto para produção ou para liberar compras até
migrarmos pedidos/configurações/sessões para armazenamento persistente (por exemplo, banco de
dados) e arquivos privados para armazenamento de objetos.

CONFIGURAÇÃO INICIAL NO NETLIFY
1. Suba o conteúdo desta pasta MelodyPro_AI_Treblo para um repositório GitHub.
2. No Netlify, importe o repositório.
3. Base directory: MelodyPro_AI_Treblo (se o repositório contiver a pasta externa).
   Publish directory: public
   Functions directory: netlify/functions
4. Configure as variáveis de ambiente no Netlify:
   TREBLO_API_KEY
   ELEVENLABS_API_KEY
   ELEVENLABS_VOICE_ID
   ADMIN_PASSWORD
   SESSION_SECRET
   MERCADOPAGO_ACCESS_TOKEN (credencial de TESTE inicialmente)
   PUBLIC_BASE_URL (URL HTTPS do site Netlify, sem barra final)
5. Não envie .env, data/settings.json, tokens ou arquivos privados ao GitHub.

WEBHOOK MERCADO PAGO
Depois de implementar e validar a persistência e segurança, a URL da função será:
https://SEU-SITE.netlify.app/api/webhooks/mercadopago
Não cadastre ainda como webhook ativo: primeiro é necessário concluir a migração de dados e
testar a função publicada. O evento escolhido no painel é Order (Mercado Pago).

MANTER DESENVOLVIMENTO LOCAL
npm install
npm start

Este pacote não altera o design do site nem remove as rotas existentes.
