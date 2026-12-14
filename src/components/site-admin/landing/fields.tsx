import { useId, useRef, useState, type ReactNode } from "react";
import { ArrowDown, ArrowUp, ImageIcon, Loader2, Plus, Trash2, Upload, Video } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { isVideoFile, LINK_TIPO_LABEL, LINK_TIPOS, LINK_TIPOS_EXTERNOS, youtubeId, type LinkTipo } from "@/lib/coach-landing";

export type UploadMedia = (file: File, kind: "image" | "video") => Promise<string | null>;

export const Panel = ({ title, hint, children }: { title: string; hint?: string; children: ReactNode }) => (
  <section className="bg-black/60 border border-white/10 rounded-2xl p-5 md:p-6 space-y-4">
    <div>
      <h2 className="font-display text-xl text-primary uppercase tracking-wider">{title}</h2>
      {hint && <p className="text-xs text-muted-foreground mt-1">{hint}</p>}
    </div>
    {children}
  </section>
);

export function TextField({ label, value, onChange, placeholder, max, rows, hint }: {
  label: string; value: string; onChange: (v: string) => void; placeholder?: string; max?: number; rows?: number; hint?: string;
}) {
  const id = useId();
  return (
    <div className="space-y-1.5">
      <Label htmlFor={id}>{label}</Label>
      {rows ? (
        <Textarea id={id} rows={rows} value={value} maxLength={max} placeholder={placeholder} onChange={(e) => onChange(e.target.value)} />
      ) : (
        <Input id={id} value={value} maxLength={max} placeholder={placeholder} onChange={(e) => onChange(e.target.value)} />
      )}
      {hint && <p className="text-xs text-muted-foreground">{hint}</p>}
    </div>
  );
}

const VALOR_PLACEHOLDER: Partial<Record<LinkTipo, string>> = {
  whatsapp: "Número com DDD, ex: 27 99999-0000",
  instagram: "@seuperfil",
  youtube: "Link do canal ou do vídeo",
  externo: "https://...",
};

/** Escolhe para onde um botão leva; pede o endereço quando o destino é de fora. */
export function ActionField({ tipo, valor, onChange }: { tipo: LinkTipo; valor: string; onChange: (tipo: LinkTipo, valor: string) => void }) {
  const externo = LINK_TIPOS_EXTERNOS.includes(tipo);
  const id = useId();
  return (
    <div className="grid gap-3 sm:grid-cols-2">
      <div className="space-y-1.5">
        <Label htmlFor={`${id}-tipo`}>Ao tocar, abre</Label>
        <select
          id={`${id}-tipo`}
          value={tipo}
          onChange={(e) => onChange(e.target.value as LinkTipo, valor)}
          className="flex h-10 w-full rounded-md border border-input bg-background px-3 text-sm text-foreground"
        >
          {LINK_TIPOS.map((t) => (
            <option key={t} value={t}>{LINK_TIPO_LABEL[t]}</option>
          ))}
        </select>
      </div>
      {externo && (
        <div className="space-y-1.5">
          <Label htmlFor={`${id}-valor`}>Endereço</Label>
          <Input id={`${id}-valor`} value={valor} placeholder={VALOR_PLACEHOLDER[tipo]} onChange={(e) => onChange(tipo, e.target.value)} />
        </div>
      )}
    </div>
  );
}

/** Imagem ou vídeo: envia um arquivo ou cola um link. */
export function MediaField({ label, hint, value, onChange, upload, accept, allowLink }: {
  label: string; hint?: string; value: string; onChange: (v: string) => void; upload: UploadMedia;
  accept: "image" | "video" | "both"; allowLink?: string;
}) {
  const inputRef = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const yt = youtubeId(value);
  const video = isVideoFile(value);
  return (
    <div className="space-y-1.5">
      <Label>{label}</Label>
      <div className="flex gap-3 items-start">
        <div className="w-20 h-20 shrink-0 rounded-lg overflow-hidden bg-white/5 border border-white/10 flex items-center justify-center">
          {yt ? (
            <img src={`https://i.ytimg.com/vi/${yt}/default.jpg`} alt="" className="w-full h-full object-cover" />
          ) : value && video ? (
            <video src={value} muted playsInline preload="metadata" className="w-full h-full object-cover" />
          ) : value ? (
            <img src={value} alt="" className="w-full h-full object-cover" />
          ) : accept === "image" ? (
            <ImageIcon className="h-5 w-5 text-muted-foreground" />
          ) : (
            <Video className="h-5 w-5 text-muted-foreground" />
          )}
        </div>
        <div className="flex-1 min-w-0 space-y-2">
          <div className="flex flex-wrap gap-2">
            <Button type="button" size="sm" variant="secondary" disabled={busy} onClick={() => inputRef.current?.click()}>
              {busy ? <Loader2 className="h-4 w-4 animate-spin mr-2" /> : <Upload className="h-4 w-4 mr-2" />}
              {value ? "Trocar arquivo" : "Enviar arquivo"}
            </Button>
            {value && (
              <Button type="button" size="sm" variant="ghost" onClick={() => onChange("")}>
                <Trash2 className="h-4 w-4 mr-2" /> Remover
              </Button>
            )}
          </div>
          {allowLink && (
            <Input value={value} placeholder={allowLink} onChange={(e) => onChange(e.target.value)} />
          )}
          {hint && <p className="text-xs text-muted-foreground">{hint}</p>}
        </div>
      </div>
      <input
        ref={inputRef}
        type="file"
        className="hidden"
        accept={accept === "image" ? "image/*" : accept === "video" ? "video/*" : "image/*,video/*"}
        onChange={async (e) => {
          const f = e.target.files?.[0];
          e.target.value = "";
          if (!f) return;
          setBusy(true);
          const url = await upload(f, f.type.startsWith("video/") ? "video" : "image");
          setBusy(false);
          if (url) onChange(url);
        }}
      />
    </div>
  );
}

/** Lista editável: adicionar, remover e mudar a ordem. */
export function ListEditor<T extends { id: string }>({ items, onChange, create, render, title, addLabel, max, empty }: {
  items: T[]; onChange: (items: T[]) => void; create: () => T; render: (item: T, update: (patch: Partial<T>) => void) => ReactNode;
  title: (item: T, index: number) => string; addLabel: string; max: number; empty?: string;
}) {
  const move = (i: number, dir: -1 | 1) => {
    const j = i + dir;
    if (j < 0 || j >= items.length) return;
    const next = [...items];
    [next[i], next[j]] = [next[j], next[i]];
    onChange(next);
  };
  return (
    <div className="space-y-3">
      {items.length === 0 && empty && <p className="text-sm text-muted-foreground">{empty}</p>}
      {items.map((item, i) => (
        <div key={item.id} className="rounded-xl border border-white/10 bg-white/[0.03] p-4 space-y-3">
          <div className="flex items-center gap-2">
            <p className="flex-1 min-w-0 truncate text-sm font-semibold text-white">{title(item, i)}</p>
            <Button type="button" size="icon" variant="ghost" className="h-8 w-8" disabled={i === 0} onClick={() => move(i, -1)} aria-label="Subir">
              <ArrowUp className="h-4 w-4" />
            </Button>
            <Button type="button" size="icon" variant="ghost" className="h-8 w-8" disabled={i === items.length - 1} onClick={() => move(i, 1)} aria-label="Descer">
              <ArrowDown className="h-4 w-4" />
            </Button>
            <Button type="button" size="icon" variant="ghost" className="h-8 w-8 text-destructive" onClick={() => onChange(items.filter((x) => x.id !== item.id))} aria-label="Remover">
              <Trash2 className="h-4 w-4" />
            </Button>
          </div>
          {render(item, (patch) => onChange(items.map((x) => (x.id === item.id ? { ...x, ...patch } : x))))}
        </div>
      ))}
      {items.length < max && (
        <Button type="button" variant="outline" size="sm" onClick={() => onChange([...items, create()])}>
          <Plus className="h-4 w-4 mr-2" /> {addLabel}
        </Button>
      )}
    </div>
  );
}
