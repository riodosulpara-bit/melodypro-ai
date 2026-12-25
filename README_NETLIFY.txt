MELODYPRO AI — VERSÃO NETLIFY COM PERSISTÊNCIA

O QUE FOI CORRIGIDO
- A API Express é executada pela Netlify Function em /api/*.
- Pedidos do Mercado Pago são gravados individualmente no Netlify Blobs (não dependem do disco temporário da Function).
- Configurações do painel (incluindo Access Token do Mercado Pago e ElevenLabs) e cadastro das faixas também usam Netlify Blobs.
- Arquivos originais, demonstrações e áudios gerados são armazenados no Netlify Blobs e servidos por rotas protegidas.
- A sessão administrativa usa cookie assinado, sem depender de memória local entre invocações.
- O Webhook consulta a Order diretamente na API autenticada do Mercado Pago antes de marcar o pedido como aprovado.
- A liberação das duas músicas originais continua condicionada à aprovação real e ao valor/referência corretos.

CONFIGURAÇÃO NO NETLIFY
1. Envie o conteúdo desta pasta para um repositório GitHub e importe-o no Netlify.
2. Publish directory: public
3. Functions directory: netlify/functions
4. Configure estas variáveis em Project configuration > Environment variables:
   ADMIN_PASSWORD       (senha forte escolhida por você)
   SESSION_SECRET       (segredo aleatório com pelo menos 32 caracteres)
   TREBLO_API_KEY       (chave da geração musical; preserva a integração Treblo)
   ELEVENLABS_API_KEY   (chave ElevenLabs, se usar locuções)
   ELEVENLABS_VOICE_ID  (opcional, voz padrão)
   PUBLIC_BASE_URL      (URL HTTPS pública completa, sem barra final)
   MERCADOPAGO_ACCESS_TOKEN (opcional se você salvar o Access Token pelo painel administrativo)
5. O Netlify Blobs é usado automaticamente pelas Functions; não é necessário criar pasta data/ nem configurar um banco externo.
6. Faça um novo deploy depois de salvar as variáveis.

MERCADO PAGO
- No painel administrativo do MelodyPro, abra Pagamento automático e salve o Access Token de TESTE primeiro.
- Use a URL pública: https://SEU-SITE.netlify.app/api/webhooks/mercadopago
- Configure notificações de Orders/Orders API para essa URL, conforme as opções disponíveis na aplicação do Mercado Pago.
- A URL de retorno do Checkout Pro é montada automaticamente com PUBLIC_BASE_URL.
- Teste o ciclo completo com credenciais de teste antes de substituir pelo Access Token de produção.
- O servidor só libera os downloads depois de consultar a Order no Mercado Pago e confirmar status processed + status_detail accredited.

OBSERVAÇÕES IMPORTANTES
- Não coloque .env, tokens, chaves ou arquivos privados no GitHub.
- O Netlify Blobs preserva pedidos e arquivos entre invocações e novos deploys.
- A geração de áudio que usa FFmpeg e chamadas longas à ElevenLabs pode esbarrar nos limites de duração/tamanho das Functions do Netlify. O fluxo de pagamento e a persistência foram corrigidos; se a produção de comerciais exceder os limites do plano, essa parte precisará rodar em um serviço Node persistente.
- Para desenvolvimento local: npm install e npm start. Localmente, os dados ficam nas pastas data/ e private/.

SEGURANÇA
- Nunca compartilhe o Access Token, ADMIN_PASSWORD, SESSION_SECRET ou arquivo .env.
- Configure HTTPS e mantenha backups dos arquivos e configurações importantes.
