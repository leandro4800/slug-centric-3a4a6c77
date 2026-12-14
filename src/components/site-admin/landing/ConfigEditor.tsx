import { useState } from "react";
import { Download, Loader2 } from "lucide-react";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { newId, type LandingConfig, type LandingLink, type LandingStat, type LinkTipo } from "@/lib/coach-landing";
import { ActionField, ListEditor, MediaField, Panel, TextField, type UploadMedia } from "./fields";

export type LandingTab = "topo" | "botoes" | "videos" | "parceiros" | "conteudo";

interface Props {
  tab: LandingTab;
  cfg: LandingConfig;
  setCfg: (updater: (prev: LandingConfig) => LandingConfig) => void;
  upload: UploadMedia;
  tenantId: string;
  nome: string;
}

const Toggle = ({ label, hint, checked, onChange }: { label: string; hint?: string; checked: boolean; onChange: (v: boolean) => void }) => (
  <label className="flex items-center justify-between gap-4 rounded-xl border border-white/10 bg-white/[0.03] px-4 py-3">
    <span>
      <span className="block text-sm font-semibold text-white">{label}</span>
      {hint && <span className="block text-xs text-muted-foreground">{hint}</span>}
    </span>
    <Switch checked={checked} onCheckedChange={onChange} />
  </label>
);

const statList = (items: LandingStat[], onChange: (v: LandingStat[]) => void, max: number, exemplo: [string, string]) => (
  <ListEditor
    items={items}
    onChange={onChange}
    max={max}
    addLabel="Adicionar número"
    create={() => ({ id: newId(), valor: "", rotulo: "" })}
    title={(s, i) => s.valor || `Número ${i + 1}`}
    render={(s, update) => (
      <div className="grid gap-3 sm:grid-cols-2">
        <TextField label="Número" value={s.valor} max={16} placeholder={exemplo[0]} onChange={(v) => update({ valor: v })} />
        <TextField label="Legenda" value={s.rotulo} max={40} placeholder={exemplo[1]} onChange={(v) => update({ rotulo: v })} />
      </div>
    )}
  />
);

export function LandingConfigEditor({ tab, cfg, setCfg, upload, tenantId, nome }: Props) {
  const [importing, setImporting] = useState(false);
  const set = <K extends keyof LandingConfig>(key: K, value: LandingConfig[K]) => setCfg((p) => ({ ...p, [key]: value }));

  const defaultLinks = (): LandingLink[] => {
    const mk = (tipo: LinkTipo, titulo: string, subtitulo: string, destaque = false): LandingLink => ({
      id: newId(), tipo, titulo, subtitulo, destaque, valor: "", selo: "",
    });
    return [
      mk("planos", `Quero ser aluno de ${nome}`, "Veja os planos e comece hoje", true),
      mk("metodo", "Conheça o método", "Assista e entenda como é o trabalho"),
      mk("app", "Conhecer o app", "Treino, dieta e evolução em um só lugar"),
      mk("whatsapp", "Fale comigo no WhatsApp", "Tire suas dúvidas antes de começar"),
      mk("instagram", "Instagram", "Treinos, bastidores e rotina"),
      mk("codigo", "Tenho código de acesso", "Resgate o código enviado pelo coach"),
      mk("entrar", "Já sou aluno", "Entrar no app"),
    ];
  };

  const importPartners = async () => {
    setImporting(true);
    const { data, error } = await supabase
      .from("parceiros")
      .select("nome, cupom, url, logo_url")
      .eq("tenant_id", tenantId)
      .eq("ativo", true)
      .order("ordem");
    setImporting(false);
    if (error) return toast.error(error.message);
    const existentes = new Set(cfg.parceiros.map((p) => p.nome.trim().toLowerCase()));
    const novos = (data || [])
      .filter((p) => p.nome && !existentes.has(p.nome.trim().toLowerCase()))
      .map((p) => ({
        id: newId(), nome: p.nome, categoria: "", descricao: "", cupom: p.cupom || "", selo: "",
        url: p.url || "", cta: "", logo_url: p.logo_url || "",
      }));
    if (novos.length === 0) return toast.info("Nenhum parceiro novo nos Links úteis do app.");
    set("parceiros", [...cfg.parceiros, ...novos].slice(0, 24));
    toast.success(`${novos.length} parceiro(s) trazido(s) do app. Salve para publicar.`);
  };

  if (tab === "topo") {
    return (
      <div className="grid gap-6 lg:grid-cols-2">
        <Panel title="Emblema e título" hint="O círculo do topo com o seu nome em arco e o título em duas linhas.">
          <div className="space-y-1.5">
            <Label>Imagem dentro do emblema</Label>
            <div className="grid grid-cols-2 gap-2">
              {(["logo", "foto"] as const).map((opt) => (
                <Button key={opt} type="button" variant={cfg.emblema === opt ? "default" : "outline"} onClick={() => set("emblema", opt)}>
                  {opt === "logo" ? "Minha logo" : "Minha foto"}
                </Button>
              ))}
            </div>
            <p className="text-xs text-muted-foreground">A logo e a foto são enviadas na aba Mídias e textos.</p>
          </div>
          <div className="grid gap-3 sm:grid-cols-2">
            <TextField label="Texto do arco direito" value={cfg.arco_direito} max={24} placeholder={nome} onChange={(v) => set("arco_direito", v)} />
            <TextField label="Texto do arco esquerdo" value={cfg.arco_esquerdo} max={22} placeholder="Ex: Desde 2015" onChange={(v) => set("arco_esquerdo", v)} />
          </div>
          <TextField label="Título, linha 1 (metálica)" value={cfg.titulo_1} max={40} placeholder="Ex: O ferro não mente." onChange={(v) => set("titulo_1", v)} />
          <TextField label="Título, linha 2 (na sua cor)" value={cfg.titulo_2} max={40} placeholder="Ex: Eu também não." onChange={(v) => set("titulo_2", v)} />
          <TextField label="Texto de apresentação" value={cfg.texto} max={320} rows={4} placeholder="Quem é você e por que treinar com você, em poucas linhas." onChange={(v) => set("texto", v)} hint="Em branco, o site usa o seu slogan." />
        </Panel>

        <div className="space-y-6">
          <Panel title="Três números do topo" hint="Aparecem logo abaixo do texto. Em branco, o site mostra os números padrão do app.">
            {statList(cfg.stats, (v) => set("stats", v), 3, ["30+", "anos de experiência"])}
          </Panel>
          <Panel title="Faixa de aviso" hint="A faixa fina acima do emblema. Em branco, ela oferece o resgate do código de acesso.">
            <TextField label="Texto do aviso" value={cfg.aviso_texto} max={90} placeholder="Ex: Turma de janeiro com vagas abertas" onChange={(v) => set("aviso_texto", v)} />
            <TextField label="Texto do link" value={cfg.aviso_acao} max={40} placeholder="Ex: Garantir minha vaga" onChange={(v) => set("aviso_acao", v)} />
            <ActionField tipo={cfg.aviso_tipo} valor={cfg.aviso_valor} onChange={(tipo, valor) => setCfg((p) => ({ ...p, aviso_tipo: tipo, aviso_valor: valor }))} />
          </Panel>
        </div>
      </div>
    );
  }

  if (tab === "botoes") {
    return (
      <Panel title="Botões do site" hint="Os cartões empilhados do topo. O botão marcado como destaque aparece na sua cor. Sem nenhum botão aqui, o site monta a lista padrão sozinho.">
        {cfg.links.length === 0 && (
          <Button type="button" variant="secondary" onClick={() => set("links", defaultLinks())}>
            Começar pela lista padrão e editar
          </Button>
        )}
        <ListEditor
          items={cfg.links}
          onChange={(v) => set("links", v)}
          max={12}
          addLabel="Adicionar botão"
          create={() => ({ id: newId(), titulo: "", subtitulo: "", tipo: "externo" as LinkTipo, valor: "", destaque: false, selo: "" })}
          title={(l, i) => l.titulo || `Botão ${i + 1}`}
          render={(l, update) => (
            <>
              <div className="grid gap-3 sm:grid-cols-2">
                <TextField label="Título" value={l.titulo} max={60} placeholder="Ex: Consultoria online" onChange={(v) => update({ titulo: v })} />
                <TextField label="Linha de apoio" value={l.subtitulo} max={110} placeholder="Ex: Treino individual, de qualquer cidade" onChange={(v) => update({ subtitulo: v })} />
              </div>
              <ActionField tipo={l.tipo} valor={l.valor} onChange={(tipo, valor) => update({ tipo, valor })} />
              <div className="grid gap-3 sm:grid-cols-2">
                <TextField label="Selo (opcional)" value={l.selo} max={18} placeholder="Ex: Em breve" onChange={(v) => update({ selo: v })} />
                <Toggle label="Destaque" hint="Mostra o botão na sua cor." checked={l.destaque} onChange={(v) => update({ destaque: v })} />
              </div>
            </>
          )}
        />
      </Panel>
    );
  }

  if (tab === "videos") {
    return (
      <div className="grid gap-6 lg:grid-cols-2">
        <Panel title="Vídeo do método" hint="Um vídeo grande com o título por cima, logo depois dos botões e parceiros.">
          <Toggle label="Mostrar esta seção" checked={cfg.metodo.ativo} onChange={(v) => set("metodo", { ...cfg.metodo, ativo: v })} />
          <MediaField
            label="Vídeo"
            accept="video"
            value={cfg.metodo.video_url}
            upload={upload}
            allowLink="ou cole um link do YouTube"
            hint="Arquivo enviado roda sozinho e sem som, com botão para ligar o áudio. Link do YouTube aparece como player."
            onChange={(v) => set("metodo", { ...cfg.metodo, video_url: v })}
          />
          <MediaField label="Imagem de capa" accept="image" value={cfg.metodo.capa_url} upload={upload} hint="Aparece enquanto o vídeo carrega, ou sozinha se não houver vídeo." onChange={(v) => set("metodo", { ...cfg.metodo, capa_url: v })} />
          <TextField label="Chamada pequena" value={cfg.metodo.chamada} max={70} placeholder={`Ex: ${nome} · desde 2015`} onChange={(v) => set("metodo", { ...cfg.metodo, chamada: v })} />
          <TextField label="Título" value={cfg.metodo.titulo} max={120} rows={2} placeholder="Ex: A musculação é a base forte para qualquer esporte." onChange={(v) => set("metodo", { ...cfg.metodo, titulo: v })} />
          <TextField label="Texto" value={cfg.metodo.texto} max={500} rows={4} onChange={(v) => set("metodo", { ...cfg.metodo, texto: v })} />
        </Panel>

        <div className="space-y-6">
          <Panel title="Destaques" hint="Vídeos curtos ou fotos que passam sozinhos, como stories. Vídeo em pé funciona melhor.">
            <TextField label="Título da seção" value={cfg.destaques_titulo} max={60} placeholder="Veja os destaques." onChange={(v) => set("destaques_titulo", v)} />
            <ListEditor
              items={cfg.destaques}
              onChange={(v) => set("destaques", v)}
              max={8}
              addLabel="Adicionar destaque"
              create={() => ({ id: newId(), titulo: "", legenda: "", midia_url: "" })}
              title={(d, i) => d.titulo || `Destaque ${i + 1}`}
              render={(d, update) => (
                <>
                  <MediaField label="Vídeo ou foto" accept="both" value={d.midia_url} upload={upload} onChange={(v) => update({ midia_url: v })} />
                  <TextField label="Título" value={d.titulo} max={50} placeholder="Ex: Correção milimétrica." onChange={(v) => update({ titulo: v })} />
                  <TextField label="Legenda" value={d.legenda} max={140} onChange={(v) => update({ legenda: v })} />
                </>
              )}
            />
          </Panel>
          <Panel title="Vídeos do YouTube" hint="Uma grade com os seus vídeos, podcasts ou participações.">
            <div className="grid gap-3 sm:grid-cols-2">
              <TextField label="Chamada pequena" value={cfg.videos_chamada} max={60} placeholder="Vídeos" onChange={(v) => set("videos_chamada", v)} />
              <TextField label="Título da seção" value={cfg.videos_titulo} max={60} placeholder="Onde você já me viu" onChange={(v) => set("videos_titulo", v)} />
            </div>
            <ListEditor
              items={cfg.videos}
              onChange={(v) => set("videos", v)}
              max={12}
              addLabel="Adicionar vídeo"
              create={() => ({ id: newId(), url: "", titulo: "", descricao: "" })}
              title={(v, i) => v.titulo || `Vídeo ${i + 1}`}
              render={(v, update) => (
                <>
                  <TextField label="Link do YouTube" value={v.url} max={300} placeholder="https://youtu.be/..." onChange={(val) => update({ url: val })} hint="Só links do YouTube são publicados." />
                  <TextField label="Título" value={v.titulo} max={90} onChange={(val) => update({ titulo: val })} />
                  <TextField label="Descrição" value={v.descricao} max={220} rows={2} onChange={(val) => update({ descricao: val })} />
                </>
              )}
            />
          </Panel>
        </div>
      </div>
    );
  }

  if (tab === "parceiros") {
    return (
      <Panel title="Parceiros" hint="Marcas que você indica, com cupom para copiar. A seção só aparece no site quando há pelo menos um parceiro, e os nomes também passam na faixa rolante.">
        <div className="grid gap-3 sm:grid-cols-2">
          <TextField label="Chamada pequena" value={cfg.parceiros_chamada} max={90} placeholder={`Quem treina com ${nome} compra com quem ele confia`} onChange={(v) => set("parceiros_chamada", v)} />
          <TextField label="Título da seção" value={cfg.parceiros_titulo} max={50} placeholder="Parceiros oficiais" onChange={(v) => set("parceiros_titulo", v)} />
        </div>
        <Button type="button" variant="secondary" size="sm" disabled={importing} onClick={importPartners}>
          {importing ? <Loader2 className="h-4 w-4 animate-spin mr-2" /> : <Download className="h-4 w-4 mr-2" />}
          Trazer parceiros dos Links úteis do app
        </Button>
        <ListEditor
          items={cfg.parceiros}
          onChange={(v) => set("parceiros", v)}
          max={24}
          addLabel="Adicionar parceiro"
          empty="Nenhum parceiro cadastrado. A seção fica escondida no site."
          create={() => ({ id: newId(), nome: "", categoria: "", descricao: "", cupom: "", selo: "", url: "", cta: "", logo_url: "" })}
          title={(p, i) => p.nome || `Parceiro ${i + 1}`}
          render={(p, update) => (
            <>
              <MediaField label="Logo" accept="image" value={p.logo_url} upload={upload} onChange={(v) => update({ logo_url: v })} />
              <div className="grid gap-3 sm:grid-cols-2">
                <TextField label="Nome da marca" value={p.nome} max={50} onChange={(v) => update({ nome: v })} />
                <TextField label="Categoria" value={p.categoria} max={36} placeholder="Ex: Suplementos" onChange={(v) => update({ categoria: v })} />
              </div>
              <TextField label="Descrição" value={p.descricao} max={240} rows={2} onChange={(v) => update({ descricao: v })} />
              <div className="grid gap-3 sm:grid-cols-2">
                <TextField label="Cupom" value={p.cupom} max={24} placeholder="Ex: COACH10" onChange={(v) => update({ cupom: v.toUpperCase() })} />
                <TextField label="Selo (opcional)" value={p.selo} max={18} placeholder="Ex: 10% OFF" onChange={(v) => update({ selo: v })} />
                <TextField label="Link do parceiro" value={p.url} max={500} placeholder="https://..." onChange={(v) => update({ url: v })} />
                <TextField label="Texto do botão" value={p.cta} max={36} placeholder="Acessar o site" onChange={(v) => update({ cta: v })} />
              </div>
            </>
          )}
        />
      </Panel>
    );
  }

  return (
    <div className="grid gap-6 lg:grid-cols-2">
      <div className="space-y-6">
        <Panel title="Frase que acende" hint="Um texto grande em que as palavras acendem conforme a pessoa rola a página.">
          <TextField label="Chamada pequena" value={cfg.frase.rotulo} max={60} placeholder="Ex: Sala de musculação > palco" onChange={(v) => set("frase", { ...cfg.frase, rotulo: v })} />
          <TextField label="Frase" value={cfg.frase.texto} max={500} rows={5} onChange={(v) => set("frase", { ...cfg.frase, texto: v })} />
          <TextField label="Assinatura" value={cfg.frase.assinatura} max={60} placeholder={nome} onChange={(v) => set("frase", { ...cfg.frase, assinatura: v })} />
        </Panel>
        <Panel title="Números grandes" hint="Até quatro números que contam sozinhos quando aparecem na tela.">
          {statList(cfg.numeros, (v) => set("numeros", v), 4, ["370 kg", "Recorde no agachamento"])}
        </Panel>
        <Panel title="Seções do app" hint="Ligue ou desligue as seções prontas do site.">
          <Toggle label="Sobre o coach" hint="Usa a sua bio da aba Mídias e textos." checked={cfg.secoes.sobre} onChange={(v) => set("secoes", { ...cfg.secoes, sobre: v })} />
          <Toggle label="O app" checked={cfg.secoes.app} onChange={(v) => set("secoes", { ...cfg.secoes, app: v })} />
          <Toggle label="Como funciona" checked={cfg.secoes.como} onChange={(v) => set("secoes", { ...cfg.secoes, como: v })} />
          <Toggle label="Depoimentos" checked={cfg.secoes.depoimentos} onChange={(v) => set("secoes", { ...cfg.secoes, depoimentos: v })} />
          <Toggle label="Dúvidas frequentes" checked={cfg.secoes.duvidas} onChange={(v) => set("secoes", { ...cfg.secoes, duvidas: v })} />
        </Panel>
      </div>

      <div className="space-y-6">
        <Panel title="Formas de acompanhamento" hint="Cartões com foto para cada jeito de trabalhar com você: presencial, consultoria online, protocolos.">
          <div className="grid gap-3 sm:grid-cols-2">
            <TextField label="Chamada pequena" value={cfg.caminhos_chamada} max={60} placeholder="Treine comigo" onChange={(v) => set("caminhos_chamada", v)} />
            <TextField label="Título da seção" value={cfg.caminhos_titulo} max={90} placeholder="Escolha como vamos trabalhar juntos" onChange={(v) => set("caminhos_titulo", v)} />
          </div>
          <ListEditor
            items={cfg.caminhos}
            onChange={(v) => set("caminhos", v)}
            max={6}
            addLabel="Adicionar forma de acompanhamento"
            create={() => ({ id: newId(), tag: "", titulo: "", texto: "", imagem_url: "", cta: "", tipo: "planos" as LinkTipo, valor: "", selo: "" })}
            title={(w, i) => w.titulo || `Cartão ${i + 1}`}
            render={(w, update) => (
              <>
                <MediaField label="Foto" accept="image" value={w.imagem_url} upload={upload} onChange={(v) => update({ imagem_url: v })} />
                <div className="grid gap-3 sm:grid-cols-2">
                  <TextField label="Título" value={w.titulo} max={60} placeholder="Ex: Consultoria online" onChange={(v) => update({ titulo: v })} />
                  <TextField label="Etiqueta" value={w.tag} max={40} placeholder="Ex: Qualquer cidade" onChange={(v) => update({ tag: v })} />
                </div>
                <TextField label="Texto" value={w.texto} max={260} rows={3} onChange={(v) => update({ texto: v })} />
                <div className="grid gap-3 sm:grid-cols-2">
                  <TextField label="Texto do botão" value={w.cta} max={40} placeholder="Saiba mais" onChange={(v) => update({ cta: v })} />
                  <TextField label="Selo (opcional)" value={w.selo} max={18} placeholder="Ex: Em breve" onChange={(v) => update({ selo: v })} />
                </div>
                <ActionField tipo={w.tipo} valor={w.valor} onChange={(tipo, valor) => update({ tipo, valor })} />
              </>
            )}
          />
        </Panel>
        <Panel title="Depoimentos" hint="Em branco, o site mostra depoimentos de exemplo. Cadastre os dos seus alunos para substituí-los.">
          <ListEditor
            items={cfg.depoimentos}
            onChange={(v) => set("depoimentos", v)}
            max={12}
            addLabel="Adicionar depoimento"
            create={() => ({ id: newId(), nome: "", detalhe: "", texto: "" })}
            title={(d, i) => d.nome || `Depoimento ${i + 1}`}
            render={(d, update) => (
              <>
                <div className="grid gap-3 sm:grid-cols-2">
                  <TextField label="Nome" value={d.nome} max={40} onChange={(v) => update({ nome: v })} />
                  <TextField label="Resultado" value={d.detalhe} max={50} placeholder="Ex: 12 kg em 5 meses" onChange={(v) => update({ detalhe: v })} />
                </div>
                <TextField label="Depoimento" value={d.texto} max={320} rows={3} onChange={(v) => update({ texto: v })} />
              </>
            )}
          />
        </Panel>
        <Panel title="Dúvidas frequentes" hint="Em branco, o site usa as perguntas padrão.">
          <ListEditor
            items={cfg.faq}
            onChange={(v) => set("faq", v)}
            max={12}
            addLabel="Adicionar pergunta"
            create={() => ({ id: newId(), pergunta: "", resposta: "" })}
            title={(f, i) => f.pergunta || `Pergunta ${i + 1}`}
            render={(f, update) => (
              <>
                <TextField label="Pergunta" value={f.pergunta} max={120} onChange={(v) => update({ pergunta: v })} />
                <TextField label="Resposta" value={f.resposta} max={500} rows={3} onChange={(v) => update({ resposta: v })} />
              </>
            )}
          />
        </Panel>
      </div>
    </div>
  );
}
