import { useState, type ReactNode } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { FunctionsHttpError } from "@supabase/supabase-js";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/hooks/use-auth";
import { useSiteTenant } from "@/hooks/use-site-tenant";
import { AdminBackButton } from "@/components/admin/AdminBackButton";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { Checkbox } from "@/components/ui/checkbox";
import { Badge } from "@/components/ui/badge";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription,
  AlertDialogFooter, AlertDialogHeader, AlertDialogTitle, AlertDialogTrigger,
} from "@/components/ui/alert-dialog";
import { toast } from "sonner";
import { BellRing, ClipboardCheck, Copy, FileText, KeyRound, Loader2, Send, ShieldAlert, Trash2 } from "lucide-react";
import { ESCOPOS, type Escopo } from "../../../supabase/functions/_shared/api-externa";
import { ENDERECOS, ERROS_DOC, EVENTOS_DOC, documentacaoMarkdown, exemploCurl } from "@/lib/api-externa-docs";

type Chave = { id: string; nome: string; prefixo: string; escopos: string[]; created_at: string; ultimo_uso_em: string | null; revogada_em: string | null };
type Hook = { id: string; nome: string; url: string; eventos: string[]; ativo: boolean; todos_coaches: boolean };
type Entrega = { id: string; webhook_id: string; evento: string; status: string; tentativas: number; http_status: number | null; erro: string | null; created_at: string };
type Auditoria = { acao: string; autor_tipo: string; autor_nome: string | null; detalhes: Record<string, any>; created_at: string };
type PlanoFila = {
  id: string; tipo: "treino" | "dieta"; status: string; aluno: string; created_at: string;
  revisado_por: string | null; revisado_em: string | null; observacoes_revisor: string | null;
  avisado_atraso_em: string | null; auditoria: Auditoria[];
};
type Estado = {
  limite_por_minuto?: number; acoes?: { id: string; acao: string; autor_nome: string; resultado: string; created_at: string; antes: unknown; depois: unknown }[];
  base_url: string; chaves: Chave[]; webhooks: Hook[]; entregas: Entrega[];
  revisao: { ativa: boolean; horas_aviso: number }; fila: PlanoFila[];
};

const STATUS_PLANO: Record<string, string> = {
  aguardando_revisao: "Aguardando revisão",
  ajustes_solicitados: "Ajustes solicitados",
  aprovado: "Aprovado",
};
const ACOES: Record<string, string> = {
  criado: "Entrou na fila", item_editado: "Item editado", item_removido: "Item removido",
  ajustes_solicitados: "Ajustes solicitados", aprovado: "Aprovado e liberado ao aluno",
  aviso_atraso: "Aviso de atraso enviado", substituido: "Substituído por um plano mais novo",
};
const EVENTO_ROTULO: Record<string, string> = {
  "cadastro.novo": "Novo cadastro",
  "assinatura.nova": "Nova assinatura",
  "assinatura.cancelada": "Cancelamento",
  "plano.aguardando_revisao": "Plano entrou na fila de revisão",
  "plano.revisao_atrasada": "Plano parado além do prazo",
};

const dataHora = (iso: string | null) =>
  iso ? new Date(iso).toLocaleString("pt-BR", { day: "2-digit", month: "2-digit", year: "2-digit", hour: "2-digit", minute: "2-digit" }) : "nunca";

async function chamar<T = any>(body: Record<string, unknown>): Promise<T> {
  const { data, error } = await supabase.functions.invoke("api-admin", { body });
  if (error) {
    let msg = error.message;
    if (error instanceof FunctionsHttpError) {
      try { msg = (await error.context.json())?.error || msg; } catch { /* mantém a mensagem padrão */ }
    }
    throw new Error(msg);
  }
  return data as T;
}

const copiar = async (texto: string, rotulo: string) => {
  try {
    await navigator.clipboard.writeText(texto);
    toast.success(`${rotulo} copiado`);
  } catch {
    toast.error("Não foi possível copiar. Selecione o texto e copie manualmente.");
  }
};

const Secao = ({ icon: Icon, titulo, descricao, children }: { icon: typeof KeyRound; titulo: string; descricao: string; children: ReactNode }) => (
  <section className="rounded-2xl border border-border/50 bg-card p-4 md:p-6 space-y-4">
    <div>
      <h2 className="font-display text-lg uppercase tracking-wider flex items-center gap-2">
        <Icon className="h-5 w-5 text-primary" /> {titulo}
      </h2>
      <p className="text-xs text-muted-foreground mt-1">{descricao}</p>
    </div>
    {children}
  </section>
);

const Codigo = ({ children }: { children: string }) => (
  <pre className="rounded-md bg-black/60 border border-border/60 p-3 text-[11px] leading-relaxed font-mono overflow-x-auto whitespace-pre">{children}</pre>
);

const ApiExterna = () => {
  const { roles, rolesReady } = useAuth();
  const { tenant } = useSiteTenant();
  const qc = useQueryClient();
  const ehAdmin = roles.some((r) => r.role === "admin" && r.tenant_id === null);
  const tenantId = tenant?.id;

  const chaveConsulta = ["api-externa", tenantId];
  const { data, isLoading, error } = useQuery({
    queryKey: chaveConsulta,
    enabled: !!tenantId && ehAdmin,
    queryFn: () => chamar<Estado>({ acao: "estado", tenant_id: tenantId }),
  });
  const recarregar = () => qc.invalidateQueries({ queryKey: chaveConsulta });

  const [nomeChave, setNomeChave] = useState("Muse");
  const [permissoes, setPermissoes] = useState<Escopo[]>(["leitura", "revisao"]);
  const [editarChave, setEditarChave] = useState<Chave | null>(null);
  const [escoposEdicao, setEscoposEdicao] = useState<Escopo[]>([]);
  const [segredoVisivel, setSegredoVisivel] = useState<{ titulo: string; aviso: string; valor: string } | null>(null);

  const [nomeHook, setNomeHook] = useState("Muse");
  const [urlHook, setUrlHook] = useState("");
  const [eventosHook, setEventosHook] = useState<string[]>(["plano.aguardando_revisao"]);
  const [todosCoaches, setTodosCoaches] = useState(false);

  const [revisaoAtiva, setRevisaoAtiva] = useState<boolean | null>(null);
  const [horas, setHoras] = useState<string | null>(null);
  const ativaAtual = revisaoAtiva ?? data?.revisao.ativa ?? false;
  const horasAtual = horas ?? String(data?.revisao.horas_aviso ?? 24);

  const acao = useMutation({
    mutationFn: (body: Record<string, unknown>) => chamar(body),
    onSuccess: () => recarregar(),
    onError: (e: Error) => toast.error(e.message),
  });

  const criarChave = async () => {
    const r = await acao.mutateAsync({
      acao: "criar_chave", tenant_id: tenantId, nome: nomeChave,
      escopos: permissoes,
    }).catch(() => null);
    if (r?.chave) {
      setSegredoVisivel({
        titulo: "Sua chave de API",
        aviso: "Copie agora e guarde como uma senha. Por segurança ela não aparece de novo: se perder, revogue e gere outra.",
        valor: r.chave,
      });
    }
  };

  const criarHook = async () => {
    const r = await acao.mutateAsync({
      acao: "criar_webhook", tenant_id: tenantId, nome: nomeHook, url: urlHook.trim(),
      eventos: eventosHook, todos_coaches: todosCoaches,
    }).catch(() => null);
    if (r?.segredo) {
      setUrlHook("");
      setSegredoVisivel({
        titulo: "Segredo de assinatura dos avisos",
        aviso: "Cole este segredo no Muse para ele conferir que os avisos vieram do Alpha Coach. Ele não aparece de novo.",
        valor: r.segredo,
      });
    }
  };

  const testarHook = async (id: string) => {
    const r = await acao.mutateAsync({ acao: "testar_webhook", id }).catch(() => null);
    if (!r) return;
    if (r.ok) toast.success("Aviso de teste entregue.");
    else toast.error(`O endereço não confirmou o recebimento${r.erro ? `: ${r.erro}` : "."}`);
  };

  const salvarRevisao = async () => {
    const n = Number(horasAtual);
    if (!Number.isInteger(n) || n < 1 || n > 720) {
      toast.error("Informe um prazo entre 1 e 720 horas.");
      return;
    }
    const r = await acao.mutateAsync({ acao: "salvar_revisao", tenant_id: tenantId, ativa: ativaAtual, horas_aviso: n }).catch(() => null);
    if (r) toast.success("Revisão de planos atualizada.");
  };

  if (!rolesReady || (ehAdmin && (isLoading || !tenantId))) {
    return <div className="flex min-h-[60vh] items-center justify-center"><Loader2 className="h-8 w-8 animate-spin text-primary" /></div>;
  }

  if (!ehAdmin) {
    return (
      <div className="p-4 md:p-8 max-w-xl space-y-4">
        <AdminBackButton to="/site/admin/dashboard" />
        <div className="rounded-2xl border border-border/50 bg-card p-6 flex gap-3">
          <ShieldAlert className="h-5 w-5 text-primary shrink-0 mt-0.5" />
          <p className="text-sm">Esta área é só do administrador da plataforma.</p>
        </div>
      </div>
    );
  }

  if (error || !data) {
    return (
      <div className="p-4 md:p-8 max-w-xl space-y-4">
        <AdminBackButton to="/site/admin/dashboard" />
        <p className="text-sm text-destructive">Não foi possível carregar: {(error as Error)?.message || "tente de novo"}.</p>
        <Button variant="outline" onClick={recarregar}>Tentar de novo</Button>
      </div>
    );
  }

  const naFila = data.fila.filter((p) => p.status !== "aprovado");
  const aprovados = data.fila.filter((p) => p.status === "aprovado");
  const chavesAtivas = data.chaves.filter((c) => !c.revogada_em);
  const nomeHookPorId = new Map(data.webhooks.map((w) => [w.id, w.nome]));

  return (
    <div className="p-4 md:p-8 space-y-6 max-w-4xl">
      <AdminBackButton to="/site/admin/dashboard" />

      <div>
        <p className="text-[10px] font-bold uppercase tracking-widest text-muted-foreground">Negócio</p>
        <h1 className="font-display text-3xl md:text-4xl uppercase italic tracking-tighter flex items-center gap-3">
          <KeyRound className="h-8 w-8 text-primary" /> API e revisão
        </h1>
        <p className="text-sm text-muted-foreground mt-2 max-w-2xl">
          Ligue um agente externo, como o Muse, para consultar números do app e revisar treinos e dietas antes de chegarem ao aluno.
        </p>
      </div>

      <Secao icon={Send} titulo="Endereço da API" descricao="É o endereço base que o agente usa em todas as chamadas.">
        <div className="flex items-center gap-2 flex-wrap">
          <code className="flex-1 min-w-[220px] rounded-md bg-black/40 border border-border/60 px-3 py-2.5 text-xs font-mono break-all text-primary">{data.base_url}</code>
          <Button size="sm" onClick={() => copiar(data.base_url, "Endereço")} className="gap-1.5"><Copy className="h-3.5 w-3.5" /> Copiar</Button>
        </div>
      </Secao>

      <Secao icon={KeyRound} titulo="Chaves de API" descricao="Cada chave é própria do app e pode ser revogada a qualquer momento. A chave completa aparece uma única vez, na hora em que é gerada.">
        <div className="grid gap-3 sm:grid-cols-[1fr_1fr_auto] sm:items-end">
          <div className="space-y-1.5">
            <Label htmlFor="nome-chave">Nome da chave</Label>
            <Input id="nome-chave" value={nomeChave} onChange={(e) => setNomeChave(e.target.value)} maxLength={60} placeholder="Ex.: Muse" />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="permissao-chave">O que ela pode fazer</Label>
            <EscolhaPermissoes value={permissoes} onChange={setPermissoes} />
          </div>
          <Button onClick={criarChave} disabled={acao.isPending || nomeChave.trim().length < 2 || permissoes.length === 0} className="gap-1.5">
            <KeyRound className="h-4 w-4" /> Gerar chave
          </Button>
        </div>

        <p className="text-xs text-muted-foreground">Limite: {data.limite_por_minuto ?? 60} chamadas por minuto por chave. Ao exceder, o agente deve aguardar o tempo informado na resposta.</p>
        <p className="text-xs text-muted-foreground">Admin permite editar alunos, planos, assinaturas e enviar avisos. Marque apenas o necessário; as três permissões são independentes.</p>
        {data.chaves.length === 0 ? (
          <p className="text-sm text-muted-foreground">Nenhuma chave gerada ainda.</p>
        ) : (
          <ul className="divide-y divide-border/50 rounded-lg border border-border/50">
            {data.chaves.map((c) => (
              <li key={c.id} className="flex flex-wrap items-center gap-x-4 gap-y-2 p-3">
                <div className="min-w-0 flex-1">
                  <div className="text-sm font-semibold flex flex-wrap items-center gap-2">
                    {c.nome}
                    {c.revogada_em
                      ? <Badge variant="outline" className="text-muted-foreground">Revogada</Badge>
                      : <Badge variant="outline">{c.escopos.join(" + ")}</Badge>}
                  </div>
                  <p className="text-xs text-muted-foreground font-mono break-all">{c.prefixo}…</p>
                  <p className="text-xs text-muted-foreground">Criada em {dataHora(c.created_at)} · Último uso: {dataHora(c.ultimo_uso_em)}</p>
                </div>
                {!c.revogada_em && <Button size="sm" variant="outline" onClick={() => { setEditarChave(c); setEscoposEdicao(c.escopos.filter((e): e is Escopo => (ESCOPOS as readonly string[]).includes(e))); }}>Permissões</Button>}
                {!c.revogada_em && (
                  <AlertDialog>
                    <AlertDialogTrigger asChild>
                      <Button size="sm" variant="outline" className="gap-1.5"><Trash2 className="h-3.5 w-3.5" /> Revogar</Button>
                    </AlertDialogTrigger>
                    <AlertDialogContent>
                      <AlertDialogHeader>
                        <AlertDialogTitle>Revogar a chave “{c.nome}”?</AlertDialogTitle>
                        <AlertDialogDescription>Quem usa esta chave perde o acesso na hora. Isso não pode ser desfeito.</AlertDialogDescription>
                      </AlertDialogHeader>
                      <AlertDialogFooter>
                        <AlertDialogCancel>Cancelar</AlertDialogCancel>
                        <AlertDialogAction onClick={() => acao.mutate({ acao: "revogar_chave", id: c.id })}>Revogar</AlertDialogAction>
                      </AlertDialogFooter>
                    </AlertDialogContent>
                  </AlertDialog>
                )}
              </li>
            ))}
          </ul>
        )}
      </Secao>

      <Secao icon={ClipboardCheck} titulo="Revisão de planos" descricao="Com a revisão ligada, treino e dieta gerados pela IA ficam na fila e só chegam ao aluno depois de aprovados. Passado o prazo, você é avisado e o plano continua parado.">
        <div className="grid gap-3 sm:grid-cols-[1fr_auto_auto] sm:items-end">
          <div className="flex items-center gap-3">
            <Switch id="revisao-ativa" checked={ativaAtual} onCheckedChange={setRevisaoAtiva} />
            <Label htmlFor="revisao-ativa">Exigir revisão antes de liberar ao aluno</Label>
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="horas-aviso">Avisar após (horas)</Label>
            <Input id="horas-aviso" inputMode="numeric" className="w-28" value={horasAtual} onChange={(e) => setHoras(e.target.value.replace(/\D/g, ""))} />
          </div>
          <Button variant="outline" onClick={salvarRevisao} disabled={acao.isPending}>Salvar</Button>
        </div>
        {ativaAtual && chavesAtivas.every((c) => !c.escopos.includes("revisao")) && (
          <p className="text-xs text-amber-400/90 bg-amber-500/10 border border-amber-500/30 rounded-md p-3">
            Nenhuma chave ativa pode revisar. Gere uma chave com “Consultar números e revisar planos”, senão os planos ficam parados na fila.
          </p>
        )}

        <div>
          <h3 className="text-sm font-semibold mb-2">Na fila ({naFila.length})</h3>
          {naFila.length === 0 ? (
            <p className="text-sm text-muted-foreground">Nenhum plano aguardando.</p>
          ) : (
            <ul className="space-y-2">{naFila.map((p) => <ItemFila key={p.id} plano={p} />)}</ul>
          )}
        </div>
        {aprovados.length > 0 && (
          <div>
            <h3 className="text-sm font-semibold mb-2">Aprovados recentemente</h3>
            <ul className="space-y-2">{aprovados.slice(0, 10).map((p) => <ItemFila key={p.id} plano={p} />)}</ul>
          </div>
        )}
      </Secao>

      <Secao icon={BellRing} titulo="Avisos automáticos" descricao="O app avisa o endereço que você cadastrar sempre que um destes eventos acontece.">
        <div className="grid gap-3 sm:grid-cols-2">
          <div className="space-y-1.5">
            <Label htmlFor="nome-hook">Nome</Label>
            <Input id="nome-hook" value={nomeHook} onChange={(e) => setNomeHook(e.target.value)} maxLength={60} />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="url-hook">Endereço que recebe os avisos</Label>
            <Input id="url-hook" type="url" inputMode="url" value={urlHook} onChange={(e) => setUrlHook(e.target.value)} placeholder="https://..." />
          </div>
        </div>
        <fieldset className="grid gap-2 sm:grid-cols-2">
          <legend className="text-sm font-medium mb-2">Avisar quando</legend>
          {Object.entries(EVENTO_ROTULO).map(([evento, rotulo]) => (
            <div key={evento} className="flex items-center gap-2">
              <Checkbox
                id={`ev-${evento}`}
                checked={eventosHook.includes(evento)}
                onCheckedChange={(v) => setEventosHook((prev) => (v ? [...new Set([...prev, evento])] : prev.filter((e) => e !== evento)))}
              />
              <Label htmlFor={`ev-${evento}`} className="font-normal">{rotulo}</Label>
            </div>
          ))}
        </fieldset>
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <Checkbox id="todos-coaches" checked={todosCoaches} onCheckedChange={(v) => setTodosCoaches(v === true)} />
            <Label htmlFor="todos-coaches" className="font-normal">Receber de todos os coaches, não só do {tenant?.nome ?? "meu perfil"}</Label>
          </div>
          <Button onClick={criarHook} disabled={acao.isPending || !urlHook.trim() || eventosHook.length === 0 || nomeHook.trim().length < 2} className="gap-1.5">
            <BellRing className="h-4 w-4" /> Cadastrar endereço
          </Button>
        </div>

        {data.webhooks.length > 0 && (
          <ul className="divide-y divide-border/50 rounded-lg border border-border/50">
            {data.webhooks.map((w) => (
              <li key={w.id} className="p-3 space-y-2">
                <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
                  <div className="min-w-0 flex-1">
                    <div className="text-sm font-semibold">{w.nome} {w.todos_coaches && <Badge variant="outline" className="ml-1">Todos os coaches</Badge>}</div>
                    <p className="text-xs text-muted-foreground break-all">{w.url}</p>
                    <p className="text-xs text-muted-foreground">{w.eventos.map((e) => EVENTO_ROTULO[e] ?? e).join(" · ")}</p>
                  </div>
                  <div className="flex items-center gap-2">
                    <Switch checked={w.ativo} aria-label={`Avisos para ${w.nome} ligados`} onCheckedChange={(v) => acao.mutate({ acao: "alternar_webhook", id: w.id, ativo: v })} />
                    <Button size="sm" variant="outline" onClick={() => testarHook(w.id)} disabled={acao.isPending}>Testar</Button>
                    <AlertDialog>
                      <AlertDialogTrigger asChild>
                        <Button size="icon" variant="outline" aria-label={`Remover ${w.nome}`}><Trash2 className="h-3.5 w-3.5" /></Button>
                      </AlertDialogTrigger>
                      <AlertDialogContent>
                        <AlertDialogHeader>
                          <AlertDialogTitle>Remover “{w.nome}”?</AlertDialogTitle>
                          <AlertDialogDescription>Este endereço deixa de receber avisos e o histórico de envios dele é apagado.</AlertDialogDescription>
                        </AlertDialogHeader>
                        <AlertDialogFooter>
                          <AlertDialogCancel>Cancelar</AlertDialogCancel>
                          <AlertDialogAction onClick={() => acao.mutate({ acao: "remover_webhook", id: w.id })}>Remover</AlertDialogAction>
                        </AlertDialogFooter>
                      </AlertDialogContent>
                    </AlertDialog>
                  </div>
                </div>
              </li>
            ))}
          </ul>
        )}

        {data.entregas.length > 0 && (
          <details className="text-sm">
            <summary className="cursor-pointer font-semibold">Últimos envios ({data.entregas.length})</summary>
            <ul className="mt-2 space-y-1 text-xs text-muted-foreground">
              {data.entregas.map((e) => (
                <li key={e.id} className="flex flex-wrap gap-x-2">
                  <span>{dataHora(e.created_at)}</span>
                  <span className="text-foreground">{nomeHookPorId.get(e.webhook_id) ?? "Endereço"}</span>
                  <span>{EVENTO_ROTULO[e.evento] ?? (e.evento === "teste" ? "Teste" : e.evento)}</span>
                  <span className={e.status === "entregue" ? "text-emerald-400" : e.status === "falhou" ? "text-destructive" : ""}>
                    {e.status === "entregue" ? "Entregue" : e.status === "falhou" ? `Falhou${e.erro ? ` (${e.erro})` : ""}` : "Enviando"}
                  </span>
                </li>
              ))}
            </ul>
          </details>
        )}
      </Secao>

      <Secao icon={FileText} titulo="Documentação" descricao="Envie x-api-key: SUA_CHAVE em todas as chamadas. As datas usam o horário de Brasília. Todas as escritas são auditadas.">
        <Button variant="outline" size="sm" className="gap-1.5" onClick={() => copiar(documentacaoMarkdown(data.base_url), "Documentação")}>
          <Copy className="h-3.5 w-3.5" /> Copiar documentação completa
        </Button>
        <div className="space-y-2">
          {ENDERECOS.map((e) => (
            <details key={`${e.metodo} ${e.caminho}`} className="rounded-lg border border-border/50 p-3">
              <summary className="cursor-pointer text-sm">
                <span className="font-mono text-xs text-primary mr-2">{e.metodo}</span>
                <span className="font-mono text-xs break-all">{e.caminho}</span>
                <span className="block text-muted-foreground mt-0.5">{e.titulo} · {`permissão: ${e.permissao}`}</span>
              </summary>
              <div className="mt-3 space-y-3">
                <p className="text-sm text-muted-foreground">{e.descricao}</p>
                {e.parametros && (
                  <ul className="text-xs text-muted-foreground space-y-1">
                    {e.parametros.map((p) => <li key={p.nome}><code className="text-foreground">{p.nome}</code>: {p.descricao}</li>)}
                  </ul>
                )}
                <p className="text-xs font-semibold">Requisição</p>
                <Codigo>{exemploCurl(data.base_url, e)}</Codigo>
                <p className="text-xs font-semibold">Resposta</p>
                <Codigo>{e.resposta}</Codigo>
              </div>
            </details>
          ))}
        </div>
        <details className="rounded-lg border border-border/50 p-3">
          <summary className="cursor-pointer text-sm font-semibold">Formato dos avisos automáticos</summary>
          <div className="mt-3 space-y-3 text-sm text-muted-foreground">
            <p>
              Cada aviso é um POST em JSON com <code className="text-foreground">id</code>, <code className="text-foreground">evento</code>,{" "}
              <code className="text-foreground">ocorrido_em</code> e <code className="text-foreground">dados</code>. A assinatura segue o padrão Standard Webhooks
              (cabeçalhos <code className="text-foreground">webhook-id</code>, <code className="text-foreground">webhook-timestamp</code> e{" "}
              <code className="text-foreground">webhook-signature</code>) e é conferida com o segredo mostrado ao cadastrar o endereço. São até 3 tentativas.
            </p>
            {EVENTOS_DOC.map((ev) => (
              <div key={ev.evento} className="space-y-1">
                <p><code className="text-foreground">{ev.evento}</code>: {ev.quando}</p>
                <Codigo>{ev.dados}</Codigo>
              </div>
            ))}
          </div>
        </details>
        <details className="rounded-lg border border-border/50 p-3">
          <summary className="cursor-pointer text-sm font-semibold">Erros</summary>
          <ul className="mt-3 text-sm text-muted-foreground space-y-1">
            {ERROS_DOC.map((er) => <li key={er.status}><code className="text-foreground">{er.status}</code>: {er.quando}</li>)}
          </ul>
        </details>
      </Secao>

      {!!data.acoes?.length && <Secao icon={ShieldAlert} titulo="Auditoria da API" descricao="Últimas 50 ações de escrita feitas pelo agente, com valores antes e depois.">
        <div className="space-y-2">{data.acoes.map((a) => <details key={a.id} className="rounded-lg border border-border/50 p-3 text-xs">
          <summary className="cursor-pointer">{dataHora(a.created_at)} · {a.acao} · {a.autor_nome} · {a.resultado}</summary>
          <Codigo>{JSON.stringify({ antes: a.antes, depois: a.depois }, null, 2)}</Codigo>
        </details>)}</div>
      </Secao>}

      <Dialog open={!!editarChave} onOpenChange={(open) => { if (!open) setEditarChave(null); }}>
        <DialogContent><DialogHeader><DialogTitle>Permissões de {editarChave?.nome}</DialogTitle>
          <DialogDescription>Alterar as permissões não muda a chave. O agente ganha ou perde acesso nas próximas chamadas.</DialogDescription></DialogHeader>
          <EscolhaPermissoes value={escoposEdicao} onChange={setEscoposEdicao} />
          <DialogFooter><Button disabled={acao.isPending || escoposEdicao.length === 0} onClick={async () => {
            const r = await acao.mutateAsync({ acao: "alterar_escopos", id: editarChave?.id, escopos: escoposEdicao }).catch(() => null);
            if (r) { setEditarChave(null); toast.success("Permissões atualizadas"); }
          }}>Salvar permissões</Button></DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={!!segredoVisivel} onOpenChange={(aberto) => { if (!aberto) setSegredoVisivel(null); }}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{segredoVisivel?.titulo}</DialogTitle>
            <DialogDescription>{segredoVisivel?.aviso}</DialogDescription>
          </DialogHeader>
          <code className="block rounded-md bg-black/60 border border-border/60 px-3 py-3 text-xs font-mono break-all select-all">{segredoVisivel?.valor}</code>
          <DialogFooter>
            <Button onClick={() => segredoVisivel && copiar(segredoVisivel.valor, "Valor")} className="gap-1.5"><Copy className="h-4 w-4" /> Copiar</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
};

const ItemFila = ({ plano }: { plano: PlanoFila }) => {
  const horas = Math.floor((Date.now() - new Date(plano.created_at).getTime()) / 3600_000);
  return (
    <li className="rounded-lg border border-border/50 p-3">
      <div className="flex flex-wrap items-center gap-2">
        <p className="text-sm font-semibold">{plano.tipo === "treino" ? "Treino" : "Dieta"} · {plano.aluno}</p>
        <Badge variant="outline">{STATUS_PLANO[plano.status] ?? plano.status}</Badge>
        {plano.avisado_atraso_em && plano.status !== "aprovado" && <Badge variant="destructive">Atrasado</Badge>}
      </div>
      <p className="text-xs text-muted-foreground mt-1">
        {plano.status === "aprovado"
          ? `Aprovado por ${plano.revisado_por ?? "revisor"} em ${dataHora(plano.revisado_em)}`
          : `Na fila há ${horas < 1 ? "menos de 1 hora" : `${horas} h`} · o aluno ainda não recebeu`}
      </p>
      {plano.observacoes_revisor && <p className="text-xs mt-1">Observações do revisor: {plano.observacoes_revisor}</p>}
      {plano.auditoria.length > 0 && (
        <details className="mt-2 text-xs">
          <summary className="cursor-pointer text-muted-foreground">Histórico ({plano.auditoria.length})</summary>
          <ul className="mt-2 space-y-1.5">
            {[...plano.auditoria].reverse().map((a, i) => (
              <li key={i}>
                <span className="text-muted-foreground">{dataHora(a.created_at)}</span>{" "}
                <span className="font-medium">{ACOES[a.acao] ?? a.acao}</span>
                {a.autor_nome && <span className="text-muted-foreground"> · {a.autor_nome}</span>}
                {a.acao === "item_editado" && a.detalhes?.depois && (
                  <span className="block text-muted-foreground break-words">
                    {Object.keys(a.detalhes.depois).map((k) => `${k}: “${a.detalhes.antes?.[k] ?? ""}” → “${a.detalhes.depois[k] ?? ""}”`).join(" · ")}
                  </span>
                )}
                {a.acao === "item_removido" && a.detalhes?.antes?.exercicio && (
                  <span className="block text-muted-foreground">{a.detalhes.antes.exercicio}</span>
                )}
              </li>
            ))}
          </ul>
        </details>
      )}
    </li>
  );
};

export default ApiExterna;

const ROTULOS_PERMISSAO: Record<Escopo, string> = {
  leitura: "Leitura — números e listas", revisao: "Revisão — planos antes de liberar", admin: "Admin — gerenciar alunos, planos e assinaturas",
};
const EscolhaPermissoes = ({ value, onChange }: { value: Escopo[]; onChange: (v: Escopo[]) => void }) => (
  <div className="space-y-2">{ESCOPOS.map((e) => <label key={e} className="flex items-center gap-2 text-xs cursor-pointer">
    <Checkbox aria-label={ROTULOS_PERMISSAO[e]} checked={value.includes(e)} onCheckedChange={(on) => onChange(on ? [...value, e] : value.filter((p) => p !== e))} />
    {ROTULOS_PERMISSAO[e]}
  </label>)}</div>
);
