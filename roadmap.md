# Roadmap

## API externa para o Muse (Alphateam)
- [x] Chaves próprias (geradas e revogáveis no painel), consultas de leitura e avisos automáticos
- [x] Tela "API e revisão" no painel, com documentação
- [x] Fila de revisão: treino/dieta gerado pela IA só chega ao aluno após aprovação; aprovar, pedir ajustes, editar itens; auditoria; aviso após X horas
- [ ] Conferir no painel real (login do admin): gerar chave, cadastrar endereço de avisos e enviar um treino da IA para a fila
- [ ] Fora da fila por enquanto: treino/dieta importado de arquivo e planos criados pelo assistente de IA do coach (conexão MCP)
- [ ] Perguntar ao aluno os equipamentos disponíveis (hoje o campo vai vazio no perfil enviado ao revisor)

## API ampliada para o Muse (permissão admin)
- [x] Planos, alunos, assinaturas, métricas e avisos pela API, com auditoria e confirmação nas ações destrutivas
- [x] Limite de 60 chamadas por minuto por chave (confirmado pelo usuário)
- [x] Tela de chaves com escolha de permissões (leitura, revisão, admin) e documentação atualizada
