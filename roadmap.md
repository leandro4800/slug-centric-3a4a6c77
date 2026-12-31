# Roadmap

## API externa para o Muse (Alphateam)
- [x] Tabelas de chaves, webhooks e entregas + contagens (migration)
- [ ] Função `api` (leitura: usuários, cadastros, atividade, assinaturas, treinos/dietas)
- [ ] Função `api-admin` (gerar/revogar chave, webhooks) só para o admin
- [ ] Função `api-webhooks` (envio assinado dos avisos)
- [ ] Tela no painel: chaves, webhooks, documentação
- [ ] Fluxo de revisão de planos (Alphateam):
  - [ ] Plano gerado automaticamente nasce "aguardando_revisao" e fica oculto para o aluno
  - [ ] Endpoints: fila, detalhe + perfil do aluno, aprovar, solicitar ajustes, editar itens
  - [ ] Webhook de novo plano na fila
  - [ ] Auditoria (quem, quando, o que mudou)
  - [ ] Aviso ao admin após X horas sem revisão (nunca libera sozinho)
- [ ] Testes, documentação e conferência final
