MELODYPRO AI — ATUALIZAÇÃO ELEVENLABS / PRÉVIA COMERCIAL

OBJETIVO DESTA ETAPA
- Primeiro configurar e testar o ElevenLabs.
- O cliente escolhe locução simples ou comercial produzido e escuta uma prévia antes de comprar.
- A prévia é limitada a 30 segundos e contém marca-d'água falada "MÚSICA TESTE".
- Nesta etapa não é criado PIX para comerciais/locuções. A integração de pagamento automático será configurada em uma etapa posterior.

INICIAR
1. Instale Node.js LTS: https://nodejs.org
2. Copie .env.example para .env.
3. Preencha ADMIN_PASSWORD, SESSION_SECRET, TREBLO_API_KEY e ELEVENLABS_API_KEY.
4. Não é necessário preencher Mercado Pago para testar as prévias ElevenLabs nesta etapa.
5. Execute npm install e depois dê dois cliques em INICIAR.bat.

ELEVENLABS
- Configure ELEVENLABS_API_KEY no .env ou pelo painel administrativo.
- A tela de comerciais consulta vozes da conta (/v2/voices) e a biblioteca compartilhada (/v1/shared-voices).
- Ao escolher uma voz compartilhada, o servidor tenta adicioná-la à coleção da conta antes de gerar o áudio.
- Locução simples: somente voz, sem música.
- Comercial produzido: voz + trilha instrumental gerada para o ritmo selecionado + efeitos opcionais + mixagem automática com redução da trilha durante a fala.
- As duas opções geram somente uma prévia de até 30 segundos com a marca-d'água falada "MÚSICA TESTE" repetida ao longo do áudio.
- Não existe botão de baixar o original nesta etapa. O arquivo completo sem marca-d'água e o pagamento serão configurados depois.
- A prévia consome uso/créditos da ElevenLabs. Music API e Sound Effects API podem ter cobrança ou limites separados; confira seu painel ElevenLabs antes de fazer muitos testes.
- A chave API fica somente no servidor e nunca é enviada ao navegador.

TREBLO
- Os endpoints existentes /api/generate, /api/status/:taskId e /api/credits foram preservados.
- Mantenha TREBLO_API_KEY no .env.

PAGAMENTO FUTURO
- O projeto mantém os endpoints e a configuração Mercado Pago existentes para a etapa posterior.
- Não é necessário configurar Access Token nem webhook para testar a prévia ElevenLabs.
- Antes de ativar vendas, testar em ambiente de teste e depois configurar Access Token de produção, domínio HTTPS e webhook.

SEGURANÇA
- Troque a senha administrativa e SESSION_SECRET.
- Não compartilhe .env nem data/settings.json.
- Não coloque chaves API em arquivos públicos ou no navegador.
- Use HTTPS, hospedagem Node.js persistente e backups da pasta data e dos arquivos privados.

IDENTIDADE VISUAL
- A página inicial foi reorganizada para seguir a referência visual enviada: neon azul/roxo/rosa, destaque para a robô MelodyPro, identidade paraense, cartões de serviços e contato Vagner Informática.
- Rodapé: logotipo pequeno com o crédito "Desenvolvido por Vagner Informática".

CORREÇÕES DESTA ENTREGA
- Corrigida a mixagem FFmpeg do comercial produzido: a faixa de voz agora é dividida explicitamente antes de alimentar o compressor sidechain e o mix final. Isso elimina o erro "Stream specifier 'voice' ... matches no streams".
- A trilha instrumental é mantida até o limite de 30 segundos; a mixagem final é limitada a 30 segundos e recebe limiter para evitar picos.
- A página inicial usa recortes visuais da imagem de referência enviada para reproduzir a composição do cabeçalho e da barra lateral no desktop. Os botões da barra lateral continuam clicáveis e levam às telas funcionais; em telas pequenas a interface retorna ao layout responsivo.
- A API Treblo e as rotas existentes de geração musical não foram alteradas nesta correção.


CHECKOUT PRO — ORDERS API (ATUALIZAÇÃO)
- Adicionada rota POST /api/checkout-pro/create, que cria orders em https://api.mercadopago.com/v1/orders e devolve checkout_url.
- Adicionada consulta GET /api/checkout-pro/status/:orderId.
- Webhook /api/webhooks/mercadopago também identifica notificações de orders e consulta a order no Mercado Pago antes de marcar como aprovada.
- O botão de compra das duas músicas originais solicita o e-mail, cria Checkout Pro e redireciona o cliente.
- Aprovação só é registrada com status processed e status_detail accredited após consulta autenticada no Mercado Pago.
- Valores atuais preservados: duas músicas R$ 15, locução simples R$ 15 e comercial produzido R$ 25. Os fluxos comerciais ainda precisam ter seus botões conectados ao novo endpoint.
- Configure o evento orders_v2 no painel do Mercado Pago e use https://SEU-DOMINIO/api/webhooks/mercadopago.
- Antes de produção, configure HTTPS, PUBLIC_BASE_URL e Access Token de produção e valide compra de ponta a ponta.
