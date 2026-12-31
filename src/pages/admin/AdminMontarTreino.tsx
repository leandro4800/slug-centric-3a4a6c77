import { useEffect, useMemo, useRef, useState } from "react";
import { useSearchParams, useParams } from "react-router-dom";
import { supabase } from "@/integrations/supabase/client";
import { useBranding } from "@/contexts/BrandingProvider";
import { useSiteTenant } from "@/hooks/use-site-tenant";
import { resolveExercicioIds, linkIdPara } from "@/lib/exerciseLink";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Loader2, Sparkles, Save, Trash2, Plus, ArrowUp, ArrowDown, Video, ChevronDown, FileDown } from "lucide-react";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { AdminBackButton } from "@/components/admin/AdminBackButton";
import { ImportPlanoIA } from "@/components/admin/ImportPlanoIA";
import { toast } from "sonner";
import { toNivelCanonico } from "@/lib/nivel-experiencia";
import jsPDF from "jspdf";
import autoTable from "jspdf-autotable";
import { loadImageDataUrl, renderPdfHeader, getTenantPrimaryRgb } from "@/lib/pdf-branding";
import { extractYouTubeId } from "@/lib/utils";
import platformLogo from "@/assets/alphacoach-logo.jpeg";
import { DivisaoPresetCard } from "@/components/admin/DivisaoPresetCard";
import { ExerciseVideoButton } from "@/components/admin/ExerciseVideoButton";
import { TecnicaAvancadaPicker, useTecnicasAvancadas } from "@/components/admin/TecnicaAvancadaPicker";
import { filtrarFightPresets, fightVideoFor, type FightDivisaoPreset } from "@/data/fightDivisoesPresets";
import { FIGHT_MODALIDADES, modalidadeLabel, toModalidadeSlug } from "@/lib/fightModalidades";
import { TRAINING_GOALS } from "@/lib/training-goals";


interface Aluno {
  id: string;
  nome_completo: string | null;
  email: string | null;
  avulso?: boolean;
}

interface PerfilTreino {
  sexo: string | null;
  idade: number | null;
  peso_kg: number | null;
  altura_cm: number | null;
  bf_pct: number | null;
  objetivo: string | null;
  frequencia_semanal: number | null;
  tempo_treino: string | null;
  pescoco_cm: number | null;
  cintura_cm: number | null;
  quadril_cm: number | null;
  lesoes: string[];
  limitacoes: string[];
}

/** Une listas de texto removendo vazios, "nenhuma" e duplicados. */
const NEGATIVOS_RESTRICAO = ["nenhuma", "nenhum", "nao", "não", "n/a", "na", "-", "nada", "sem lesao", "sem lesão"];
const uniqStrings = (arr: (string | null | undefined)[]): string[] => {
  const out: string[] = [];
  for (const raw of arr) {
    const v = String(raw ?? "").trim();
    if (!v) continue;
    const n = v.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
    if (NEGATIVOS_RESTRICAO.includes(n)) continue;
    if (out.some((o) => o.toLowerCase() === v.toLowerCase())) continue;
    out.push(v);
  }
  return out;
};

/** Info de restrições retornada pela IA (trava clínica). */
interface RestricoesAplicadas {
  gravidade: string;
  regioes: string[];
  relato: string;
  bloqueados: { dia: string; nome: string; motivo: string; substituto: string }[];
}


interface ExercicioPrescrito {
  dia_semana: string;
  ordem: number;
  exercicio: string;
  series: string;
  repeticoes: string;
  cadencia?: string;
  detalhes_execucao?: string;
  tempo_descanso_segundos?: number | null;
  observacao: string;
  tecnica_avancada?: string;
  video_url?: string | null;
  referencia_exercicio_id?: string | null;
}

type DiaGeradoIA = {
  dia?: string;
  exercicios?: Array<{
    nome?: string;
    series?: string;
    repeticoes?: string;
    cadencia?: string;
    detalhes_execucao?: string;
    observacao?: string;
  }>;
};

const normalizarTexto = (texto: string) =>
  texto.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();

const tokensMusculares = (texto: string) =>
  normalizarTexto(texto)
    .split(" ")
    .filter((token) => token.length > 2 && !["treino", "dia", "seg", "ter", "qua", "qui", "sex", "sab", "dom", "completa", "completas"].includes(token));

const mapearDiasParaEstrutura = (diasIA: DiaGeradoIA[], divisoes: string[]): ExercicioPrescrito[] => {
  const diasComExercicios = diasIA.filter((d) => Array.isArray(d.exercicios) && d.exercicios.length > 0 && !/\boff\b|descanso/i.test(d.dia || ""));
  if (diasComExercicios.length === 0) return [];
  const usados = new Set<number>();
  let rrCursor = 0;

  return divisoes.flatMap((diaEstrutura, posDivisao) => {
    const esperados = tokensMusculares(diaEstrutura);
    // 1) tenta casar por tokens musculares em dia ainda não usado
    let idxDia = diasComExercicios.findIndex((d, idx) => {
      if (usados.has(idx)) return false;
      const gerado = normalizarTexto(d.dia || "");
      return esperados.length > 0 && esperados.some((token) => gerado.includes(token));
    });
    // 2) pega primeiro dia não usado
    if (idxDia < 0) idxDia = diasComExercicios.findIndex((_, idx) => !usados.has(idx));
    // 3) round-robin — reutiliza um dia da IA para NUNCA deixar uma divisão sem exercícios.
    //    Assim uma divisão ABCDEF sempre produz 6 dias no banco, mesmo que a IA tenha devolvido menos.
    if (idxDia < 0) {
      idxDia = rrCursor % diasComExercicios.length;
      rrCursor += 1;
    } else {
      usados.add(idxDia);
    }

    return (diasComExercicios[idxDia].exercicios || []).map((e, idx) => ({
      dia_semana: diaEstrutura,
      ordem: idx,
      exercicio: e.nome || "",
      series: e.series || "",
      repeticoes: e.repeticoes || "",
      cadencia: e.cadencia || "",
      detalhes_execucao: e.detalhes_execucao || "",
      // A observação do treino deve ser preenchida manualmente pelo coach.
      // Não reaproveitamos observações da IA para não gerar "Ponto fraco", N/A, PSE ou numerações indevidas na planilha.
      observacao: "",
    }));
  });
};

const classificarNivel = (tempo: string | null): "Iniciante" | "Intermediário" | "Avançado" | "Atleta de Alto Nível" => {
  if (!tempo) return "Iniciante";
  const t = tempo.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
  if (t.includes("alto")) return "Atleta de Alto Nível";
  if (t.includes("avan") || t.includes("3 a") || t.includes("4 a") || t.includes("5+")) return "Avançado";
  if (t.includes("inter") || t.includes("1 a") || t.includes("2 a")) return "Intermediário";
  return "Iniciante";
};

// === PRESETS DE DIVISÃO (baseados no curso "Além da Genética") ===
// Cada preset tem id, label amigável, frequência ideal e os dias com combinações musculares já definidas.
type DivisaoPreset = {
  id: string;
  label: string;
  freq: number;
  publico: "unisex" | "feminino";
  nivel: ("Iniciante" | "Intermediário" | "Avançado" | "Atleta de Alto Nível")[];
  dias: string[];
};

const DIVISOES_PRESETS: DivisaoPreset[] = [
  // ===== 2x semana =====
  { id: "ini-2x-fb", label: "Iniciante 2x — Full Body AB", freq: 2, publico: "unisex", nivel: ["Iniciante"], dias: ["A — Full Body (Quad/Peito/Costas)", "B — Full Body (Post/Ombro/Braços)"] },
  { id: "ul-2x", label: "Upper/Lower 2x — Intermediário/Avançado", freq: 2, publico: "unisex", nivel: ["Intermediário", "Avançado", "Atleta de Alto Nível"], dias: ["Upper — Peito/Costas/Ombro/Braços", "Lower — Pernas Completas"] },
  { id: "fem-2x-ini", label: "Mulher 2x Iniciante — Inferior Glúteo / Superior Leve", freq: 2, publico: "feminino", nivel: ["Iniciante"], dias: ["A — Glúteo/Posterior/Quadríceps (técnica)", "B — Superior Leve + Glúteo Acessório"] },
  { id: "fem-2x-ab", label: "Mulher 2x Intermediária — Inferior/Superior", freq: 2, publico: "feminino", nivel: ["Intermediário"], dias: ["A — Glúteo/Posterior/Quadríceps", "B — Superior + Glúteo Acessório"] },
  { id: "fem-2x-av", label: "Mulher 2x Avançada — Glúteo Foco / Full Superior", freq: 2, publico: "feminino", nivel: ["Avançado", "Atleta de Alto Nível"], dias: ["A — Glúteo/Posterior (alta intensidade)", "B — Superior Completo + Quadríceps"] },

  // ===== 3x semana =====
  { id: "ini-3x-fb", label: "Iniciante 3x — Full Body ABC", freq: 3, publico: "unisex", nivel: ["Iniciante"], dias: ["A — Full Body (ênfase Pernas)", "B — Full Body (ênfase Peito/Costas)", "C — Full Body (ênfase Ombro/Braços)"] },
  { id: "ppl-3x", label: "PPL 3x — Push / Pull / Legs", freq: 3, publico: "unisex", nivel: ["Intermediário", "Avançado"], dias: ["Push — Peito/Ombro/Tríceps", "Pull — Costas/Bíceps", "Legs — Pernas Completas"] },
  { id: "abc-peitotri", label: "ABC 3x — Peito+Tríceps / Costas+Bíceps / Pernas", freq: 3, publico: "unisex", nivel: ["Intermediário", "Avançado"], dias: ["A — Peito + Tríceps + Ombro Anterior", "B — Costas + Bíceps + Ombro Posterior", "C — Pernas Completas"] },
  { id: "abc-peitobi", label: "ABC 3x — Peito+Bíceps / Costas+Tríceps / Pernas", freq: 3, publico: "unisex", nivel: ["Intermediário", "Avançado"], dias: ["A — Peito + Bíceps", "B — Costas + Tríceps", "C — Pernas + Ombro"] },
  { id: "fem-3x-ini", label: "Mulher 3x Iniciante — Inferior/Superior/Glúteo", freq: 3, publico: "feminino", nivel: ["Iniciante"], dias: ["A — Inferior (Quadríceps/Posterior técnica)", "B — Superior Leve + Core", "C — Glúteo + Panturrilha"] },
  { id: "fem-3x-int", label: "Mulher 3x Intermediária — Glúteo 2x", freq: 3, publico: "feminino", nivel: ["Intermediário"], dias: ["A — Glúteo/Posterior", "B — Superior (Costas/Ombro/Peito leve)", "C — Quadríceps/Panturrilha + Glúteo Acessório"] },
  { id: "fem-3x-av", label: "Mulher 3x Avançada — Glúteo 2x + Quadríceps", freq: 3, publico: "feminino", nivel: ["Avançado", "Atleta de Alto Nível"], dias: ["A — Glúteo/Posterior (pesado)", "B — Quadríceps + Panturrilha", "C — Superior + Glúteo Acessório"] },

  // ===== 4x semana =====
  { id: "ini-4x-fb", label: "Iniciante 4x — Full Body ABCD", freq: 4, publico: "unisex", nivel: ["Iniciante"], dias: ["A — Full Body (Pernas)", "B — Full Body (Peito/Costas)", "C — Full Body (Ombro/Braços)", "D — Full Body (Posterior/Core)"] },
  { id: "abcd-peitotri", label: "ABCD 4x — Peito+Tri / Costas+Bi / Pernas / Ombro", freq: 4, publico: "unisex", nivel: ["Intermediário", "Avançado"], dias: ["A — Peito + Tríceps", "B — Costas + Bíceps", "C — Pernas Completas", "D — Ombro + Trapézio + Braços"] },
  { id: "abcd-peitobi", label: "ABCD 4x — Peito+Bi / Costas+Tri / Pernas / Ombro", freq: 4, publico: "unisex", nivel: ["Intermediário", "Avançado"], dias: ["A — Peito + Bíceps", "B — Costas + Tríceps", "C — Pernas Completas", "D — Ombro + Trapézio + Antebraço"] },
  { id: "ppl-ul-4x", label: "Upper/Lower 4x — 2x Superior + 2x Inferior", freq: 4, publico: "unisex", nivel: ["Intermediário", "Avançado"], dias: ["Upper A — Peito/Costas/Ombro", "Lower A — Quadríceps/Glúteo", "Upper B — Braços/Ombro Lateral", "Lower B — Posterior/Panturrilha"] },
  { id: "ppl-abc-4x", label: "PPL+1 4x — Push / Pull / Legs / Ênfase Fraco", freq: 4, publico: "unisex", nivel: ["Intermediário", "Avançado"], dias: ["Push — Peito/Ombro/Tríceps", "Pull — Costas/Bíceps", "Legs — Pernas", "D — Ênfase Ponto Fraco"] },
  { id: "fem-4x-ini", label: "Mulher 4x Iniciante — Inferior/Superior alternado", freq: 4, publico: "feminino", nivel: ["Iniciante"], dias: ["A — Glúteo/Posterior (técnica)", "B — Superior Leve (Costas/Ombro)", "C — Quadríceps/Panturrilha", "D — Glúteo Acessório + Core"] },
  { id: "fem-4x-ab", label: "Mulher 4x Intermediária — Glúteo/Quad alternado", freq: 4, publico: "feminino", nivel: ["Intermediário"], dias: ["A — Glúteo/Posterior", "B — Peito/Ombro", "C — Glúteo/Quadríceps", "D — Costas/Braços"] },
  { id: "fem-4x-ul", label: "Mulher 4x Avançada — Upper/Lower com foco Glúteo", freq: 4, publico: "feminino", nivel: ["Avançado", "Atleta de Alto Nível"], dias: ["Lower A — Glúteo/Posterior", "Upper A — Costas/Ombro", "Lower B — Quadríceps/Glúteo", "Upper B — Peito/Braços"] },

  // ===== 5x semana =====
  { id: "abcde-inf", label: "ABCDE 5x — Ênfase Inferiores", freq: 5, publico: "unisex", nivel: ["Intermediário", "Avançado"], dias: ["A — Quadríceps", "B — Peito + Tríceps", "C — Costas + Bíceps", "D — Posterior + Glúteo", "E — Ombro + Trapézio"] },
  { id: "abcde-sup", label: "ABCDE 5x — Ênfase Superiores", freq: 5, publico: "unisex", nivel: ["Intermediário", "Avançado"], dias: ["A — Peito (Foco)", "B — Costas (Largura)", "C — Pernas Completas", "D — Ombro Completo", "E — Braços (Bi+Tri)"] },
  { id: "ppl-ul-5x", label: "PPL+UL 5x — Push/Pull/Legs/Upper/Lower", freq: 5, publico: "unisex", nivel: ["Avançado"], dias: ["Push", "Pull", "Legs", "Upper (Ênfase fraco)", "Lower (Ênfase fraco)"] },
  { id: "fem-5x-ini", label: "Mulher 5x Iniciante — Distribuído com técnica", freq: 5, publico: "feminino", nivel: ["Iniciante"], dias: ["A — Glúteo/Posterior (técnica)", "B — Superior Leve (Costas/Ombro)", "C — Quadríceps/Panturrilha", "D — Glúteo Acessório + Core", "E — Full Body Leve (revisão)"] },
  { id: "fem-5x-int", label: "Mulher 5x Intermediária — Glúteo 2x + Quad", freq: 5, publico: "feminino", nivel: ["Intermediário"], dias: ["A — Glúteo/Posterior", "B — Peito/Ombro", "C — Quadríceps + Panturrilha", "D — Glúteo Acessório", "E — Costas/Braços"] },
  { id: "fem-5x-quad", label: "Mulher 5x Avançada — Ênfase Quadríceps", freq: 5, publico: "feminino", nivel: ["Avançado", "Atleta de Alto Nível"], dias: ["A — Quadríceps", "B — Glúteo/Posterior", "C — Peito/Ombro", "D — Quadríceps + Panturrilha", "E — Costas/Braços"] },
  { id: "abcde-classic-alpha", label: "ABCDE 5x — Clássica (Peito+Tri / Costas+Bi / Pernas Quad / Ombro / Pernas Posterior)", freq: 5, publico: "unisex", nivel: ["Intermediário", "Avançado"], dias: ["Seg — Peito + Tríceps + Estímulo Anterior de Ombro", "Ter — Costas + Bíceps + Estímulo Posterior de Ombro", "Qua — Perna Completa (ênfase Quadríceps)", "Sex — Ombro Completo (Anterior/Lateral/Posterior + Trapézio)", "Sáb — Perna Completa (ênfase Posterior + Glúteo)"] },
  { id: "abcde-dorsal-sab", label: "ABCDE 5x — Sábado Dorsal+Peito (ênfase Dorsal)", freq: 5, publico: "unisex", nivel: ["Intermediário", "Avançado"], dias: ["Seg — Peito + Tríceps + Estímulo Anterior de Ombro", "Ter — Costas + Bíceps + Estímulo Posterior de Ombro", "Qua — Perna Completa (ênfase Quadríceps + Panturrilha)", "Sex — Ombro Completo (Anterior/Lateral/Posterior + Trapézio)", "Sáb — Costas + Peito (ênfase Dorsal — Largura e Espessura)"] },

  // ===== 6x semana =====
  { id: "abcdef-av", label: "ABCDEF 6x — Super Avançado (1 músculo/dia)", freq: 6, publico: "unisex", nivel: ["Avançado", "Atleta de Alto Nível"], dias: ["A — Peito", "B — Costas", "C — Pernas (Quad)", "D — Ombro", "E — Braços (Bi+Tri)", "F — Posterior + Glúteo + Trapézio"] },
  { id: "ppl-2x", label: "PPL 6x — Push/Pull/Legs 2x semana", freq: 6, publico: "unisex", nivel: ["Avançado", "Atleta de Alto Nível"], dias: ["Push A", "Pull A", "Legs A (Quad + Glúteo)", "Push B", "Pull B", "Legs B (Posterior + Glúteo)"] },
  { id: "abcdef-int-segsab", label: "ABCDEF 6x — Intermediário Seg a Sáb (descanso só domingo)", freq: 6, publico: "unisex", nivel: ["Intermediário", "Avançado"], dias: ["Seg — Peito + Tríceps", "Ter — Costas + Bíceps", "Qua — Perna Completa (ênfase Quadríceps)", "Qui — Ombro Completo + Trapézio", "Sex — Braços (Bíceps + Tríceps) + Antebraço", "Sáb — Posterior + Glúteo + Panturrilha"] },
  { id: "ppl-2x-int-segsab", label: "PPL 6x — Intermediário Seg a Sáb (Push/Pull/Legs 2x)", freq: 6, publico: "unisex", nivel: ["Intermediário", "Avançado"], dias: ["Seg — Push A (Peito/Ombro/Tríceps)", "Ter — Pull A (Costas/Bíceps)", "Qua — Legs A (Quadríceps/Glúteo)", "Qui — Push B (Ombro/Peito Superior/Tríceps)", "Sex — Pull B (Costas Espessura/Bíceps)", "Sáb — Legs B (Posterior/Glúteo/Panturrilha)"] },
  { id: "abcdef-int-alternado", label: "ABCDEF 6x — Intermediário Superior/Inferior alternado (Seg a Sáb)", freq: 6, publico: "unisex", nivel: ["Intermediário"], dias: ["Seg — Peito + Ombro Anterior", "Ter — Quadríceps + Panturrilha", "Qua — Costas + Ombro Posterior", "Qui — Posterior de Coxa + Glúteo", "Sex — Ombro Lateral + Trapézio", "Sáb — Braços (Bi + Tri) + Core"] },
  { id: "fem-6x-int", label: "Mulher 6x Intermediária — Glúteo 3x", freq: 6, publico: "feminino", nivel: ["Intermediário"], dias: ["A — Glúteo/Posterior", "B — Costas/Ombro", "C — Quadríceps + Panturrilha", "D — Glúteo Acessório + Core", "E — Peito/Braços", "F — Glúteo/Posterior (volume)"] },
  { id: "fem-6x-av", label: "Mulher 6x Avançada — Glúteo 3x + Quad 2x", freq: 6, publico: "feminino", nivel: ["Avançado", "Atleta de Alto Nível"], dias: ["A — Glúteo (pesado)", "B — Quadríceps", "C — Costas/Ombro", "D — Glúteo/Posterior", "E — Peito/Braços", "F — Quadríceps + Panturrilha"] },

  // ===== 6x — Alto Nível com técnicas de intensificação =====
  { id: "abcdef-av-restpause", label: "ABCDEF 6x — Alto Nível com Rest-Pause", freq: 6, publico: "unisex", nivel: ["Atleta de Alto Nível"], dias: ["A — Peito (Rest-Pause nas séries finais)", "B — Costas (Drop-set no fechamento)", "C — Quadríceps + Panturrilha (Cluster sets)", "D — Ombro Completo (Rest-Pause lateral)", "E — Braços Bi+Tri (Bi-set antagonistas)", "F — Posterior + Glúteo + Trapézio (Tensão contínua)"] },
  { id: "abcdef-av-dropset", label: "ABCDEF 6x — Alto Nível com Drop-set & Bi-set", freq: 6, publico: "unisex", nivel: ["Atleta de Alto Nível"], dias: ["A — Peito (Drop-set triplo no isolador)", "B — Costas (Bi-set largura+espessura)", "C — Quadríceps (Pré-exaustão + Drop-set)", "D — Ombro (Tri-set 3 cabeças)", "E — Braços (Bi-set agonista/antagonista)", "F — Glúteo + Posterior + Panturrilha (Drop-set)"] },
  { id: "abcdef-av-fst7", label: "ABCDEF 6x — Alto Nível FST-7 (7x fechamento)", freq: 6, publico: "unisex", nivel: ["Atleta de Alto Nível"], dias: ["A — Peito (FST-7 no crossover)", "B — Costas (FST-7 na pulldown)", "C — Quadríceps (FST-7 na cadeira extensora)", "D — Ombro (FST-7 na elevação lateral)", "E — Braços (FST-7 rosca + tríceps corda)", "F — Glúteo + Posterior (FST-7 no glúteo)"] },
  { id: "abcdef-av-heavyduty", label: "ABCDEF 6x — Alto Nível Heavy Duty (falha absoluta)", freq: 6, publico: "unisex", nivel: ["Atleta de Alto Nível"], dias: ["A — Peito (1 série até falha + forçadas)", "B — Costas (Falha + negativas assistidas)", "C — Quadríceps (Falha total + parciais)", "D — Ombro (Falha + isometria)", "E — Braços (Falha + rest-pause 15s)", "F — Glúteo + Posterior (Falha + drop)"] },
  { id: "abcdef-av-pre-exaust", label: "ABCDEF 6x — Alto Nível Pré-Exaustão", freq: 6, publico: "unisex", nivel: ["Atleta de Alto Nível"], dias: ["A — Peito (Crucifixo antes do supino)", "B — Costas (Pullover antes da remada)", "C — Quadríceps (Cadeira antes do agachamento)", "D — Ombro (Elevação lateral antes do desenvolvimento)", "E — Braços (Isolador antes do composto)", "F — Glúteo (Coice antes do hip thrust) + Posterior"] },
];

// Mostra TODOS os presets compatíveis com o NÍVEL do aluno (independente da
// frequência semanal escolhida) — assim Iniciante/Intermediário/Avançado/Atleta
// sempre vêem várias opções clássicas (ABC, PPL, UL, ABCDE, ABCDEF, Full Body…).
// Os que casam exatamente com a frequência escolhida vêm primeiro.
const normalize = (s: string) =>
  s.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().trim();
const filtrarPresets = (frequencia: number, sexo: string | null, nivel: string) => {
  const fem = !!sexo && normalize(sexo).startsWith("f");
  const publicosPermitidos = fem ? ["feminino", "unisex"] : ["unisex"];
  const nivelN = normalize(nivel);
  const candidatos = DIVISOES_PRESETS.filter((p) => {
    if (!publicosPermitidos.includes(p.publico)) return false;
    return p.nivel.some((n) => normalize(n) === nivelN);
  });
  return candidatos.sort((a, b) => {
    const aExato = a.freq === frequencia ? 0 : 1;
    const bExato = b.freq === frequencia ? 0 : 1;
    if (aExato !== bExato) return aExato - bExato;
    if (fem && a.publico !== b.publico) return a.publico === "feminino" ? -1 : 1;
    const da = Math.abs(a.freq - frequencia);
    const db = Math.abs(b.freq - frequencia);
    if (da !== db) return da - db;
    return a.freq - b.freq;
  });
};

const sugerirDivisoes = (frequencia: number, sexo: string | null, nivel: string): string[] => {
  const candidatos = filtrarPresets(frequencia, sexo, nivel);
  return candidatos[0]?.dias || ["Treino A", "Treino B", "Treino C", "Treino D"];
};

const contemFullBody = (texto: string) => /full\s*body|corpo\s*todo/i.test(texto);
const fullBodyBloqueado = (nivel: string, divisoes: string[]) =>
  nivel !== "Iniciante" && divisoes.some(contemFullBody);

// Mapeia as divisões de treino (A, B, C...) para os dias da semana escolhidos pelo aluno na anamnese.
// Ex.: ["Push A","Pull A","Legs A","Push B","Pull B","Legs B"] + [Seg..Sáb]
//   → "Seg — Push A", "Ter — Pull A", "Qua — Legs A", "Qui — Push B", ...
const WD_FULL = ["segunda", "terca", "quarta", "quinta", "sexta", "sabado", "domingo"];
const WD_LABEL = ["Seg", "Ter", "Qua", "Qui", "Sex", "Sáb", "Dom"];
const normDia = (s: string) => (s || "").toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "");
const idxDiaSemana = (s: string): number => {
  const n = normDia(s);
  const i = WD_FULL.findIndex((d) => n.includes(d));
  if (i >= 0) return i;
  return ["seg", "ter", "qua", "qui", "sex", "sab", "dom"].findIndex((d) => n.startsWith(d));
};

export function mapearDiasSemana(dias: string[], disponibilidade: string[]): Record<string, string> {
  const mapa: Record<string, string> = {};
  const disponiveis = (disponibilidade || [])
    .map(idxDiaSemana)
    .filter((i) => i >= 0)
    .sort((a, b) => a - b);
  if (!dias.length) return mapa;

  // Ordem de prescrição: pela letra da divisão quando existir, senão a ordem já definida
  const ordenados = [...dias].sort((a, b) => {
    const la = a.match(/\b([A-F])\b/)?.[1];
    const lb = b.match(/\b([A-F])\b/)?.[1];
    if (la && lb && la !== lb) return la.charCodeAt(0) - lb.charCodeAt(0);
    return dias.indexOf(a) - dias.indexOf(b);
  });

  ordenados.forEach((dia, pos) => {
    if (idxDiaSemana(dia) >= 0) {
      mapa[dia] = dia; // já contém o dia da semana no nome
      return;
    }
    if (!disponiveis.length) {
      mapa[dia] = dia;
      return;
    }
    const wd = disponiveis[pos % disponiveis.length];
    mapa[dia] = `${WD_LABEL[wd]} — ${dia}`;
  });
  return mapa;
}

const AdminMontarTreino = () => {
  const [searchParams] = useSearchParams();
  const { slug } = useParams<{ slug: string }>();
  const { tenant: brandingTenant } = useBranding();
  // No painel do site (/site/admin) não existe slug na URL, então o BrandingProvider
  // pode não ter tenant resolvido. Nesse caso usamos o tenant do coach logado,
  // senão a lista de alunos e o perfil do atleta ficam vazios.
  const { tenant: siteTenant } = useSiteTenant();
  const tenant = useMemo<any>(
    () => brandingTenant ?? siteTenant ?? null,
    [brandingTenant, siteTenant],
  );
  const [alunos, setAlunos] = useState<Aluno[]>([]);
  const [alunoId, setAlunoId] = useState<string>(searchParams.get("aluno") || "");
  const [isAvulso, setIsAvulso] = useState(searchParams.get("avulso") === "1");
  const [perfil, setPerfil] = useState<PerfilTreino>({
    sexo: "", idade: null, peso_kg: null, altura_cm: null, bf_pct: null,
    objetivo: "hipertrofia", frequencia_semanal: 4, tempo_treino: "Iniciante",
    pescoco_cm: null, cintura_cm: null, quadril_cm: null,
    lesoes: [], limitacoes: [],
  });
  const [exercicios, setExercicios] = useState<ExercicioPrescrito[]>([]);
  const [diasDisponiveis, setDiasDisponiveis] = useState<string[]>([]);
  const [cardio, setCardio] = useState<string>("");
  const [generating, setGenerating] = useState(false);
  const [saving, setSaving] = useState(false);
  const [pendingReview, setPendingReview] = useState(false);
  // Revisão externa (perfis com revisão ligada): treino que veio da IA vai para a fila
  // e só chega ao aluno depois de aprovado. Vale até trocar de aluno, mesmo após reenviar.
  const [geradoPorIA, setGeradoPorIA] = useState(false);
  const [revisaoAtiva, setRevisaoAtiva] = useState(false);
  useEffect(() => { setGeradoPorIA(false); }, [alunoId]);
  useEffect(() => {
    if (!tenant?.id) { setRevisaoAtiva(false); return; }
    let vivo = true;
    (supabase as any).rpc("revisao_planos_ativa", { _tenant: tenant.id }).then(({ data }: any) => {
      if (vivo) setRevisaoAtiva(data === true);
    });
    return () => { vivo = false; };
  }, [tenant?.id]);
  const [restricoesIA, setRestricoesIA] = useState<RestricoesAplicadas | null>(null);
  const [perfilLoading, setPerfilLoading] = useState(Boolean(searchParams.get("aluno")));
  const [divisaoSelecionadaId, setDivisaoSelecionadaId] = useState<string>("");
  const [divisaoCustom, setDivisaoCustom] = useState<string[]>([]);
  const [estimulosExtras, setEstimulosExtras] = useState<string[]>([]);
  const [biblioteca, setBiblioteca] = useState<Array<{ id: string; nome: string; grupo_muscular: string; video_url: string | null; video_coach_url: string | null; descricao?: string | null }>>([]);
  const { tecnicas, reloadTecnicas } = useTecnicasAvancadas(tenant?.id);
  // === MODO AVANÇADO (edição livre da divisão antes de gerar com IA) ===
  const [modoAvancado, setModoAvancado] = useState(false);
  const [diasAvancado, setDiasAvancado] = useState<Array<{ label: string; qtd: number }>>([]);
  // === SEGMENTO LUTA (CT) — divisões por modalidade + nível ===
  const isFight = String((tenant as any)?.vertical || "") === "fight";
  const [modalidadeLuta, setModalidadeLuta] = useState<string>("bjj");
  // Lutas escolhidas pelo aluno (aluno_modalidades_luta) — só tenants de luta e aluno não avulso
  const [lutasAluno, setLutasAluno] = useState<Array<{ modalidade: string; nivel: string | null }>>([]);
  const [lutasReady, setLutasReady] = useState(false);
  const usaLutas = isFight && !!alunoId && !isAvulso;
  const lutaKey = usaLutas ? (lutasReady ? modalidadeLuta : "") : "-";

  // Rascunho local do treino em montagem (não some ao sair da tela antes de publicar)
  const draftKey = alunoId
    ? `montar-treino-draft:${tenant?.id || ""}:${alunoId}${usaLutas ? `:${modalidadeLuta}` : ""}`
    : "";
  // Chave do rascunho a que os exercícios atuais pertencem (evita gravar treino de uma luta no rascunho de outra)
  const loadedDraftKeyRef = useRef<string>("");
  const lerRascunho = () => {
    if (!draftKey) return null;
    try {
      const raw = localStorage.getItem(draftKey);
      return raw ? JSON.parse(raw) : null;
    } catch {
      return null;
    }
  };
  const restaurarRascunho = () => {
    const rascunho: any = lerRascunho();
    const exs: ExercicioPrescrito[] = Array.isArray(rascunho?.exercicios) ? rascunho.exercicios : [];
    if (exs.length === 0) {
      setExercicios([]);
      return;
    }
    setExercicios(exs);
    if (Array.isArray(rascunho?.divisaoCustom) && rascunho.divisaoCustom.length > 0) {
      setDivisaoCustom(rascunho.divisaoCustom);
      setDivisaoSelecionadaId("custom-editar");
    }
    setCardio(rascunho?.cardio || "");
    setPendingReview(true);
    // rascunho que veio da IA continua precisando de revisão depois de recarregar a tela
    setGeradoPorIA(rascunho?.geradoPorIA === true);
    toast.info(`Rascunho do treino restaurado (${exs.length} exercícios). Publique para enviar ao aluno.`);
  };


  useEffect(() => {
    if (!tenant) return;
    void (async () => {
      // Merge biblioteca tenant-scoped + referencia_exercicios (vídeos técnicos globais)
      const [bibRes, refRes] = await Promise.all([
        supabase
          .from("biblioteca_exercicios")
          .select("id, nome, grupo_muscular, video_url, video_coach_url")
          .eq("tenant_id", tenant.id),
        supabase
          .from("referencia_exercicios")
          .select("id, nome_exercicio, grupamento_muscular, url_video, descricao"),
      ]);
      const bib = ((bibRes.data as any[]) || []).map((b) => ({
        id: b.id,
        nome: b.nome,
        grupo_muscular: b.grupo_muscular || "",
        video_url: b.video_url,
        video_coach_url: b.video_coach_url,
        descricao: null as string | null,
      }));
      const ref = ((refRes.data as any[]) || []).map((r) => ({
        id: r.id,
        nome: r.nome_exercicio,
        grupo_muscular: r.grupamento_muscular || "",
        video_url: r.url_video,
        video_coach_url: null as string | null,
        descricao: (r.descricao as string | null) || null,
      }));
      // Dedup por nome normalizado, biblioteca tenant tem prioridade
      const seen = new Set<string>();
      const merged: typeof bib = [];
      for (const item of [...bib, ...ref]) {
        const key = normalizarTexto(item.nome || "");
        if (!key || seen.has(key)) continue;
        seen.add(key);
        merged.push(item);
      }
      merged.sort((a, b) => a.nome.localeCompare(b.nome));
      setBiblioteca(merged);
    })();
  }, [tenant]);

  // Sincroniza alunoId com o parâmetro da URL (?aluno=...) sempre que muda.
  useEffect(() => {
    const urlAluno = searchParams.get("aluno") || "";
    setIsAvulso(searchParams.get("avulso") === "1");
    setAlunoId((prev) => (prev === urlAluno ? prev : urlAluno));
  }, [searchParams]);

  useEffect(() => {
    if (!tenant) return;
    void (async () => {
      const [{ data }, { data: avulsoData }] = await Promise.all([
        supabase
        .from("perfis")
        .select("id, nome_completo, email")
          .eq("tenant_id", tenant.id),
        (supabase as any)
          .from("avaliacao_avulsa_alunos")
          .select("id, nome, email")
          .eq("tenant_id", tenant.id)
          .order("created_at", { ascending: false }),
      ]);
      const lista = ((data as Aluno[]) || []).filter((a) => a.id !== tenant.owner_user_id);
      const avulsos = ((avulsoData as any[]) || []).map((a) => ({
        id: a.id,
        nome_completo: `${a.nome} (avulso)`,
        email: a.email,
        avulso: true,
      }));
      // Se o aluno selecionado (via URL) não está na lista, busca-o à parte e inclui.
      if (alunoId && !isAvulso && !lista.some((a) => a.id === alunoId)) {
        const { data: extra } = await supabase
          .from("perfis")
          .select("id, nome_completo, email")
          .eq("id", alunoId)
          .maybeSingle();
        if (extra) lista.unshift(extra as Aluno);
      }
      lista.sort((a, b) => (a.nome_completo || "").localeCompare(b.nome_completo || ""));
      setAlunos([...lista, ...avulsos]);
    })();
  }, [tenant, alunoId, isAvulso]);

  useEffect(() => {
    if (!alunoId || !tenant) {
      setPerfilLoading(false);
      return;
    }
    if (usaLutas && !lutasReady) return;
    const draftKeyAtual = draftKey;
    loadedDraftKeyRef.current = "";
    void (async () => {
      setPerfilLoading(true);
      setExercicios([]);
      setCardio("");
      setPendingReview(false);
      const avulsoRes = isAvulso
        ? await (supabase as any)
          .from("avaliacao_avulsa_alunos")
          .select("nome, sexo, data_nascimento, peso_inicial_kg, altura_cm, treino_json")
          .eq("id", alunoId)
          .eq("tenant_id", tenant.id)
          .maybeSingle()
        : { data: null };
      const avulso = avulsoRes.data as any;
      // Buscar em paralelo todas as fontes do perfil real do aluno
      const [perfilTreinoRes, perfilRes, avaliacaoRes, anamneseRes] = isAvulso ? [
        { data: null },
        { data: avulso ? { sexo: avulso.sexo, data_nascimento: avulso.data_nascimento } : null },
        await supabase.from("avaliacoes_fisicas").select("peso_kg, altura_cm, bf_pct_calculado, idade, sexo").eq("aluno_id", alunoId).order("data", { ascending: false }).limit(1).maybeSingle(),
        { data: null },
      ] : await Promise.all([
        supabase.from("perfis_treino").select("*").eq("aluno_id", alunoId).maybeSingle(),
        supabase.from("perfis").select("sexo, data_nascimento").eq("id", alunoId).maybeSingle(),
        supabase.from("avaliacoes_fisicas").select("peso_kg, altura_cm, bf_pct_calculado, idade, sexo").eq("aluno_id", alunoId).order("data", { ascending: false }).limit(1).maybeSingle(),
        supabase.from("anamnese_aluno").select("nivel_experiencia, anos_treino, lesoes_atuais, cirurgias, doencas, disponibilidade_dias").eq("aluno_id", alunoId).maybeSingle(),
      ]);

      const pt = perfilTreinoRes.data as any;
      const pr = perfilRes.data as any;
      const av = avaliacaoRes.data as any;
      const an = anamneseRes.data as any;
      setDiasDisponiveis(Array.isArray(an?.disponibilidade_dias) ? an.disponibilidade_dias : []);


      // Calcular idade a partir de data_nascimento se necessário
      let idadeCalc: number | null = null;
      if (pr?.data_nascimento) {
        const nasc = new Date(pr.data_nascimento);
        idadeCalc = Math.floor((Date.now() - nasc.getTime()) / (365.25 * 24 * 60 * 60 * 1000));
      }

      // Mesclar: perfis_treino (overrides do coach) > avaliacao/anamnese/perfis
      const sexoMesclado = pt?.sexo || pr?.sexo || av?.sexo || "";
      const tempoMesclado = toNivelCanonico(pt?.tempo_treino || an?.nivel_experiencia) || "Iniciante";

      setPerfil({
        sexo: sexoMesclado,
        idade: pt?.idade ?? av?.idade ?? idadeCalc,
        peso_kg: pt?.peso_kg ?? av?.peso_kg ?? avulso?.peso_inicial_kg ?? null,
        altura_cm: pt?.altura_cm ?? av?.altura_cm ?? avulso?.altura_cm ?? null,
        bf_pct: pt?.bf_pct ?? av?.bf_pct_calculado ?? null,
        pescoco_cm: pt?.pescoco_cm ?? av?.pescoco_cm ?? null,
        cintura_cm: pt?.cintura_cm ?? av?.cintura_cm ?? null,
        quadril_cm: pt?.quadril_cm ?? av?.quadril_cm ?? null,
        objetivo: pt?.objetivo || "hipertrofia",
        frequencia_semanal: pt?.frequencia_semanal || (Array.isArray(an?.disponibilidade_dias) && an.disponibilidade_dias.length >= 2 ? Math.min(6, an.disponibilidade_dias.length) : 4),
        tempo_treino: tempoMesclado,
        // União (não substituição): overrides do coach + tudo que o aluno declarou na anamnese
        lesoes: uniqStrings([
          ...(pt?.lesoes || []),
          an?.lesoes_atuais || "",
          an?.cirurgias ? `Cirurgia: ${an.cirurgias}` : "",
        ]),
        limitacoes: uniqStrings([...(pt?.limitacoes || []), ...(an?.doencas || [])]),
      });

      if (isAvulso) {
        const tj: any = avulso?.treino_json || null;
        const exs: any[] = Array.isArray(tj?.exercicios) ? tj.exercicios : [];
        if (exs.length > 0) {
          const carregados: ExercicioPrescrito[] = exs.map((r: any, i: number) => ({
            dia_semana: r.dia_semana || "",
            ordem: typeof r.ordem === "number" ? r.ordem : i,
            exercicio: r.exercicio || "",
            series: r.series || "",
            repeticoes: r.repeticoes || "",
            cadencia: r.cadencia || "",
            detalhes_execucao: r.detalhes_execucao || "",
            tempo_descanso_segundos: r.tempo_descanso_segundos ?? 90,
            observacao: r.observacao || "",
            tecnica_avancada: r.tecnica_avancada || "",
          }));
          const diasUnicos = [...new Set(carregados.map((e) => e.dia_semana))].filter(Boolean);
          setExercicios(carregados);
          if (diasUnicos.length > 0) {
            setDivisaoCustom(diasUnicos);
            setDivisaoSelecionadaId("custom-editar");
          }
          setPendingReview(true);
          toast.info(`Treino avulso carregado (${carregados.length} exercícios).`);
        } else {
          restaurarRascunho();
        }
      } else {
        let tpQuery = supabase
          .from("treinos_prescritos")
          .select("dia_semana, dia_ordem, ordem, exercicio, series, repeticoes, observacao, cadencia, detalhes_execucao, tempo_descanso_segundos, tecnica_avancada, video_url, referencia_exercicio_id")
          .eq("aluno_id", alunoId)
          .eq("tenant_id", tenant.id)
          .order("dia_ordem", { nullsFirst: false })
          .order("ordem");
        // CT de luta: carrega só o treino da luta selecionada (ou legado sem luta)
        if (usaLutas) tpQuery = tpQuery.or(`modalidade.eq.${modalidadeLuta},modalidade.is.null`);
        const { data: tp } = await tpQuery;
        if (tp && tp.length > 0) {
          const carregados: ExercicioPrescrito[] = (tp as any[]).map((r, i) => ({
            dia_semana: r.dia_semana || "",
            ordem: typeof r.ordem === "number" ? r.ordem : i,
            exercicio: r.exercicio || "",
            series: r.series || "",
            repeticoes: r.repeticoes || "",
            cadencia: r.cadencia || "",
            detalhes_execucao: r.detalhes_execucao || "",
            tempo_descanso_segundos: r.tempo_descanso_segundos ?? 90,
            observacao: r.observacao || "",
            tecnica_avancada: r.tecnica_avancada || "",
            video_url: r.video_url ?? null,
            referencia_exercicio_id: r.referencia_exercicio_id ?? null,
          }));
          const diasUnicos = [...new Set(carregados.map((e) => e.dia_semana))].filter(Boolean);
          setExercicios(carregados);
          if (diasUnicos.length > 0) {
            setDivisaoCustom(diasUnicos);
            setDivisaoSelecionadaId("custom-editar");
          }
          setPendingReview(true);
          if (searchParams.get("edit") === "true") {
            toast.success(`Treino carregado para edição (${tp.length} exercícios).`);
          } else {
            toast.info(`Treino atual carregado (${tp.length} exercícios). Edite ou gere novamente para substituir.`);
          }
        } else {
          restaurarRascunho();
        }
      }
      loadedDraftKeyRef.current = draftKeyAtual;
      setPerfilLoading(false);
    })();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [alunoId, tenant, isAvulso, lutaKey]);

  // Guarda o rascunho enquanto o coach monta o treino (evita perder ao sair da tela)
  useEffect(() => {
    if (!draftKey || perfilLoading || loadedDraftKeyRef.current !== draftKey) return;
    try {
      if (exercicios.length === 0) localStorage.removeItem(draftKey);
      else localStorage.setItem(draftKey, JSON.stringify({ exercicios, cardio, divisaoCustom, geradoPorIA }));
    } catch {
      /* armazenamento indisponível */
    }
  }, [draftKey, perfilLoading, exercicios, cardio, divisaoCustom, geradoPorIA]);

  const nivel = useMemo(() => classificarNivel(perfil.tempo_treino), [perfil.tempo_treino]);

  // Lutas do atleta (CT de luta) — aluno_modalidades_luta; sem registro, cai no perfil antigo
  useEffect(() => {
    setLutasAluno([]);
    setLutasReady(false);
    if (!usaLutas || !tenant?.id) return;
    let cancel = false;
    void (async () => {
      const [{ data: lutas }, { data: perfilLuta }] = await Promise.all([
        (supabase as any)
          .from("aluno_modalidades_luta")
          .select("modalidade, nivel, created_at")
          .eq("aluno_id", alunoId)
          .eq("tenant_id", tenant.id)
          .order("created_at"),
        supabase.from("perfis").select("modalidade_luta").eq("id", alunoId).maybeSingle(),
      ]);
      if (cancel) return;
      const lista = ((lutas as any[]) || [])
        .map((l) => ({ modalidade: toModalidadeSlug(l.modalidade) || l.modalidade, nivel: l.nivel ?? null }));
      setLutasAluno(lista);
      const inicial = lista[0]?.modalidade || toModalidadeSlug((perfilLuta as any)?.modalidade_luta) || "bjj";
      setModalidadeLuta(inicial);
      setLutasReady(true);
    })();
    return () => { cancel = true; };
  }, [usaLutas, alunoId, tenant?.id]);

  const lutaSelecionada = lutasAluno.find((l) => l.modalidade === modalidadeLuta) || null;
  const NIVEL_LUTA_LABEL: Record<string, "Iniciante" | "Intermediário" | "Avançado"> = {
    iniciante: "Iniciante", intermediario: "Intermediário", avancado: "Avançado",
  };
  const nivelFight = (lutaSelecionada?.nivel && NIVEL_LUTA_LABEL[lutaSelecionada.nivel]) || nivel;

  const salvarLutaAluno = async (modalidade: string, nivelLuta: string | null) => {
    if (!tenant?.id || !alunoId) return false;
    const { error } = await (supabase as any)
      .from("aluno_modalidades_luta")
      .upsert({ aluno_id: alunoId, tenant_id: tenant.id, modalidade, nivel: nivelLuta }, { onConflict: "aluno_id,modalidade" });
    if (error) {
      toast.error("Não foi possível salvar a luta: " + error.message);
      return false;
    }
    return true;
  };
  const adicionarLuta = async (modalidade: string) => {
    if (!(await salvarLutaAluno(modalidade, "iniciante"))) return;
    setLutasAluno((prev) => [...prev, { modalidade, nivel: "iniciante" }]);
    setModalidadeLuta(modalidade);
    toast.success(`${modalidadeLabel(modalidade)} adicionada ao aluno.`);
  };
  const alterarNivelLuta = async (nivelLuta: string) => {
    if (!lutaSelecionada) return;
    if (!(await salvarLutaAluno(lutaSelecionada.modalidade, nivelLuta))) return;
    setLutasAluno((prev) => prev.map((l) => (l.modalidade === lutaSelecionada.modalidade ? { ...l, nivel: nivelLuta } : l)));
    toast.success(`Nível de ${modalidadeLabel(lutaSelecionada.modalidade)} atualizado.`);
  };
  const removerLuta = async () => {
    if (!lutaSelecionada || !tenant?.id || !alunoId) return;
    const alvo = lutaSelecionada.modalidade;
    const { error } = await (supabase as any)
      .from("aluno_modalidades_luta")
      .delete()
      .eq("aluno_id", alunoId)
      .eq("tenant_id", tenant.id)
      .eq("modalidade", alvo);
    if (error) {
      toast.error("Não foi possível remover a luta: " + error.message);
      return;
    }
    const restantes = lutasAluno.filter((l) => l.modalidade !== alvo);
    setLutasAluno(restantes);
    if (restantes[0]) setModalidadeLuta(restantes[0].modalidade);
    toast.success(`${modalidadeLabel(alvo)} removida do aluno.`);
  };

  // Presets de luta (modalidade + nível) — substituem os de musculação em tenants 'fight'
  const fightPresets = useMemo(
    () => (isFight ? filtrarFightPresets(modalidadeLuta, nivelFight, perfil.frequencia_semanal || 4) : []),
    [isFight, modalidadeLuta, nivelFight, perfil.frequencia_semanal],
  );

  // Presets aplicáveis ao perfil atual (freq + sexo + nível)
  const presetsDisponiveis = useMemo(() => {
    if (isFight) {
      return fightPresets.map((p) => ({
        id: p.id,
        label: p.label,
        freq: p.freq,
        publico: "unisex" as const,
        nivel: [p.nivel] as DivisaoPreset["nivel"],
        dias: p.dias.map((d) => d.label),
      }));
    }
    return filtrarPresets(perfil.frequencia_semanal || 4, perfil.sexo, nivel);
  }, [isFight, fightPresets, perfil.frequencia_semanal, perfil.sexo, nivel]);

  // Auto-seleciona primeiro preset quando muda contexto
  useEffect(() => {
    if (presetsDisponiveis.length > 0 && !presetsDisponiveis.find((p) => p.id === divisaoSelecionadaId)) {
      setDivisaoSelecionadaId(presetsDisponiveis[0].id);
      setDivisaoCustom(presetsDisponiveis[0].dias);
    }
  }, [presetsDisponiveis, divisaoSelecionadaId]);


  const divisoes = divisaoCustom.length > 0
    ? divisaoCustom
    : sugerirDivisoes(perfil.frequencia_semanal || 4, perfil.sexo, nivel);

  const salvarPerfil = async (silent = false) => {
    if (!alunoId || !tenant) return;
    if (isAvulso) {
      if (!silent) toast.info("Avaliação avulsa não altera perfil do app. Gere o PDF após revisar.");
      return;
    }
    const { error } = await supabase
      .from("perfis_treino")
      .upsert({ aluno_id: alunoId, tenant_id: tenant.id, ...perfil } as any, { onConflict: "aluno_id" });
    if (error) {
      if (!silent) toast.error(error.message);
    } else {
      if (!silent) toast.success("Perfil salvo.");
    }
  };

  /** CT de luta: aplica a divisão pronta (modalidade + nível) já com exercícios e vídeos. */
  const aplicarFightPreset = async (preset: FightDivisaoPreset) => {
    setPendingReview(true);
    setCardio("");
    setDivisaoSelecionadaId(preset.id);
    setDivisaoCustom(preset.dias.map((d) => d.label));

    const novos: ExercicioPrescrito[] = [];
    preset.dias.forEach((dia) => {
      dia.exercicios.forEach((e, i) => {
        novos.push({
          dia_semana: dia.label,
          ordem: i,
          exercicio: e.nome,
          series: e.series,
          repeticoes: e.repeticoes,
          observacao: e.obs || "",
        });
      });
    });
    setExercicios(novos);

    // Garante que cada exercício tenha vídeo de referência na biblioteca do CT
    if (tenant?.id) {
      try {
        const { data: authData } = await supabase.auth.getUser();
        const uid = authData?.user?.id;
        if (!uid) throw new Error("Sessão expirada — faça login novamente.");
        const existentes = new Set(
          biblioteca.map((b) => b.nome.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().trim()),
        );
        const novosRefs = novos
          .map((e) => ({ nome: e.exercicio, video: fightVideoFor(e.exercicio) }))
          .filter((r) => r.video)
          .filter((r, idx, arr) => arr.findIndex((x) => x.nome === r.nome) === idx)
          .filter(
            (r) =>
              !existentes.has(r.nome.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().trim()),
          )
          .map((r) => ({
            tenant_id: tenant.id,
            profissional_id: uid,
            nome_exercicio: r.nome,
            url_video: r.video as string,
            modalidade: preset.modalidade,
          }));
        if (novosRefs.length > 0) {
          const { error } = await (supabase as any).from("referencia_exercicios").insert(novosRefs);
          if (error) throw error;
        }
      } catch (e: any) {
        console.error("[referencia_exercicios] falha ao salvar vídeos de referência:", e);
        toast.error(`Vídeos de referência não foram salvos: ${e?.message || "erro desconhecido"}`);
      }
    }

    toast.success(`${preset.label} aplicada · ${novos.length} exercícios — revise e salve.`);
  };

  const prepararGeracaoDaDivisao = (preset?: DivisaoPreset) => {

    setPendingReview(false);
    setCardio("");
    setExercicios([]);
    if (preset) {
      setDivisaoSelecionadaId(preset.id);
      setDivisaoCustom(preset.dias);
      void gerarComIA(preset.dias);
      return;
    }
    void gerarComIA(divisoes);
  };

  const gerarComIA = async (divisoesParaGerar = divisoes, customPrompt?: string) => {
    if (!alunoId || !tenant) {
      toast.error("Selecione um aluno.");
      return;
    }
    if (perfilLoading) {
      toast.error("Aguarde carregar os dados do aluno antes de gerar.");
      return;
    }
    if (fullBodyBloqueado(nivel, divisoesParaGerar)) {
      toast.error("Full Body é permitido apenas para iniciantes. Escolha uma divisão split.");
      return;
    }
    if (!divisoesParaGerar.length) {
      toast.error("Escolha uma divisão antes de gerar o treino.");
      return;
    }
    setGenerating(true);
    try {
      if (!isAvulso) await salvarPerfil(true);
      // Usa a biblioteca já mesclada (biblioteca_exercicios + referencia_exercicios/vídeos técnicos)
      // para garantir que a IA gere com os MESMOS nomes que têm vídeo cadastrado.
      const bibliotecaParaIA = biblioteca.map((b) => ({
        nome: b.nome,
        grupo_muscular: b.grupo_muscular,
        tem_video: !!(b.video_coach_url || b.video_url),
      }));

      const promptFromUrl = searchParams.get("prompt");
      const activePrompt = customPrompt || promptFromUrl || "";

      const { data, error } = await supabase.functions.invoke("gerar-treino-ia", {
        body: { perfil: { ...perfil, aluno_id: alunoId, avulso: isAvulso }, biblioteca: bibliotecaParaIA, divisoes: divisoesParaGerar, tenant_id: tenant.id, prompt: activePrompt, estimulos_extras: estimulosExtras, ...(usaLutas ? { modalidade: modalidadeLuta } : {}) },
      });
      if (error) {
        // supabase-js esconde o corpo do erro ("non-2xx status code"); tenta ler a mensagem real.
        let msg = "";
        try {
          const ctx: any = (error as any).context;
          if (ctx && typeof ctx.json === "function") msg = (await ctx.json())?.error || "";
        } catch { /* ignore */ }
        throw new Error(msg || "Não foi possível gerar agora. Tente novamente em alguns segundos.");
      }

      if ((data as any)?.error && !(data as any)?.fallback) throw new Error((data as any).error);

      const novos = mapearDiasParaEstrutura((data.dias || []) as DiaGeradoIA[], divisoesParaGerar);
      if (novos.length === 0) throw new Error("A IA não retornou exercícios para a divisão escolhida. Tente gerar novamente.");
      setExercicios(novos);
      setCardio(data.cardio || "");
      setPendingReview(true);
      setGeradoPorIA(true);
      const rest = (data as any)?.restricoes_aplicadas as RestricoesAplicadas | null;
      setRestricoesIA(rest ?? null);
      if (rest) {
        toast.warning(
          rest.bloqueados?.length > 0
            ? `Restrição clínica: ${rest.bloqueados.length} exercício(s) contraindicado(s) substituído(s). Revise o treino.`
            : "Aluno com restrição clínica — o treino foi adaptado. Revise antes de enviar.",
          { duration: 8000 },
        );
      }
      if ((data as any)?.fallback) {
        toast.warning((data as any).error || "Rascunho gerado para revisão porque a IA oscilou.");
      } else {
        toast.success(`Treino gerado · ${novos.length} exercícios — revise antes de salvar`);
      }

      // Auto-persist treino do aluno avulso (rascunho) para permitir re-download posterior do PDF
      if (isAvulso) {
        try {
          await (supabase as any)
            .from("avaliacao_avulsa_alunos")
            .update({
              treino_json: {
                exercicios: novos,
                cardio: data.cardio || "",
                perfil: { objetivo: perfil.objetivo, nivel: perfil.tempo_treino, frequencia: perfil.frequencia_semanal },
              },
            })
            .eq("id", alunoId);
        } catch (err) {
          console.warn("Falha ao auto-salvar treino avulso:", err);
        }
      }

      if (searchParams.get("andDiet") === "true") {
        toast.info("Revise e confirme o treino antes de montar a dieta.");
      }
    } catch (e: any) {
      toast.error(e.message || "Falha ao gerar.");
    } finally {
      setGenerating(false);
    }
  };

  const salvarPrescricao = async (manualExercicios?: ExercicioPrescrito[]) => {
    if (!alunoId || !tenant) return;
    const exerciciosToSave = manualExercicios || exercicios;
    if (exerciciosToSave.length === 0) {
      toast.error("Gere ou adicione exercícios antes de salvar.");
      return;
    }
    if (exerciciosToSave.some((e) => e.tempo_descanso_segundos != null &&
      (!Number.isInteger(e.tempo_descanso_segundos) || e.tempo_descanso_segundos < 0))) {
      toast.error("Informe o descanso em segundos inteiros, sem valores negativos.");
      return;
    }
    setSaving(true);
    try {
      if (isAvulso) {
        const payload = {
          exercicios: exerciciosToSave.map((e) => ({
            dia_semana: e.dia_semana,
            ordem: e.ordem,
            exercicio: e.exercicio,
            series: e.series,
            repeticoes: e.repeticoes,
            cadencia: e.cadencia,
            detalhes_execucao: e.detalhes_execucao,
            tempo_descanso_segundos: e.tempo_descanso_segundos ?? 90,
            observacao: e.observacao,
            tecnica_avancada: e.tecnica_avancada || null,
          })),
          cardio,
          perfil: { objetivo: perfil.objetivo, nivel: perfil.tempo_treino, frequencia: perfil.frequencia_semanal },
        };
        const { error } = await (supabase as any)
          .from("avaliacao_avulsa_alunos")
          .update({ treino_json: payload })
          .eq("id", alunoId);
        if (error) throw error;
        toast.success(`Treino avulso salvo (${exerciciosToSave.length} exercícios). Você pode gerar o PDF quando quiser.`);
        setPendingReview(false);
        return;
      }
      const { data: alunoTenant, error: alunoError } = await supabase
        .from("perfis")
        .select("tenant_id")
        .eq("id", alunoId)
        .eq("tenant_id", tenant.id)
        .maybeSingle();
      if (alunoError) throw alunoError;
      if (!alunoTenant) throw new Error("Este aluno não pertence a este tenant.");

      // Mapeia cada divisão de treino (A, B, C...) para o dia da semana escolhido pelo aluno
      const mapaDias = mapearDiasSemana(
        [...new Set(exerciciosToSave.map((e) => e.dia_semana))],
        diasDisponiveis
      );

      const linkMap = await resolveExercicioIds(tenant.id, exerciciosToSave.map((e) => e.exercicio));

      // dia_ordem segue a ordem de aparição dos dias no editor (1, 2, 3...)
      const ordemDias = new Map<string, number>();
      const rows = exerciciosToSave.map((e) => {
        const dia = mapaDias[e.dia_semana] || e.dia_semana;
        if (!ordemDias.has(dia)) ordemDias.set(dia, ordemDias.size + 1);
        return {
          tenant_id: tenant.id,
          aluno_id: alunoId,
          dia_semana: dia,
          dia_ordem: ordemDias.get(dia)!,
          ordem: e.ordem,
          ordem_execucao: e.ordem,
          exercicio: e.exercicio,
          series: e.series,
          repeticoes: e.repeticoes,
          cadencia: e.cadencia,
          detalhes_execucao: e.detalhes_execucao,
          tempo_descanso_segundos: e.tempo_descanso_segundos ?? 90,
          observacao: e.observacao,
          tecnica_avancada: e.tecnica_avancada || null,
          referencia_exercicio_id: linkIdPara(linkMap, e.exercicio) ?? e.referencia_exercicio_id ?? null,
          // preserva o vídeo já vinculado (só é limpo quando o nome do exercício muda)
          video_url: e.video_url ?? null,
          status: "ativo",
          modalidade: usaLutas ? modalidadeLuta : null,
        };
      });

      // Confere de novo na hora de salvar: se não der para saber se a revisão está ligada,
      // o treino da IA não segue para o aluno.
      let exigeRevisao = false;
      if (geradoPorIA && !manualExercicios) {
        const { data: ativa, error: ativaErr } = await (supabase as any).rpc("revisao_planos_ativa", { _tenant: tenant.id });
        if (ativaErr) throw new Error("Não foi possível conferir a revisão de planos. Tente salvar de novo.");
        exigeRevisao = ativa === true;
      }
      if (exigeRevisao) {
        // O treino atual do aluno fica como está; o novo só entra depois da aprovação.
        const { error: revErr } = await (supabase as any).rpc("enviar_treino_para_revisao", {
          _tenant: tenant.id,
          _aluno: alunoId,
          _exercicios: rows.map(({ tenant_id: _t, aluno_id: _a, status: _s, modalidade: _m, ...item }) => item),
          _cardio: cardio || null,
          _modalidade: usaLutas ? modalidadeLuta : null,
        });
        if (revErr) throw revErr;
        toast.success(`Treino enviado para revisão · ${rows.length} exercícios. O aluno só recebe depois de aprovado.`, { duration: 8000 });
        setPendingReview(false);
        return;
      }

      let deleteQuery = supabase
        .from("treinos_prescritos")
        .delete()
        .eq("aluno_id", alunoId)
        .eq("tenant_id", tenant.id);
      // CT de luta: um treino por luta — só substitui o da luta selecionada (ou legado sem luta)
      if (usaLutas) deleteQuery = deleteQuery.or(`modalidade.eq.${modalidadeLuta},modalidade.is.null`);
      const { error: deleteError } = await deleteQuery;
      if (deleteError) throw deleteError;

      const { error } = await supabase.from("treinos_prescritos").insert(rows);
      if (error) throw error;
      toast.success(`Prescrição salva para o aluno · ${rows.length} exercícios`);
      
      // Enviar notificação push
      try {
        const { data: pushData, error: pushErr } = await supabase.functions.invoke("fcm-notifications", {
          body: {
            user_id: alunoId,
            title: "Novo Treino Disponível! 🏋️‍♂️",
            body: "Seu coach atualizou sua ficha de treino. Confira agora no app!",
          },
        });
        if (pushErr) throw pushErr;
        if (pushData?.skipped) {
          toast.message("Treino salvo, mas o aluno ainda não ativou as notificações.");
        }
      } catch (pushErr) {
        console.error("Erro ao enviar push:", pushErr);
        toast.message("Treino salvo. Push falhou — aluno pode não ter token ativo.");
      }

      setPendingReview(false);
    } catch (e: any) {
      toast.error(e.message || "Erro ao salvar prescrição.");
    } finally {
      setSaving(false);
    }
  };

  const updateEx = (idx: number, patch: Partial<ExercicioPrescrito>) => {
    setExercicios((prev) =>
      prev.map((e, i) => {
        if (i !== idx) return e;
        // Trocou o exercício? o vídeo antigo não vale mais — será resolvido pela referência
        const trocouExercicio =
          patch.exercicio !== undefined && patch.exercicio.trim() !== (e.exercicio || "").trim();
        return trocouExercicio
          ? { ...e, ...patch, video_url: null, referencia_exercicio_id: null }
          : { ...e, ...patch };
      }),
    );
  };
  const removeEx = (idx: number) => setExercicios((prev) => prev.filter((_, i) => i !== idx));
  const renameDia = (oldName: string, newName: string) => {
    const trimmed = (newName || "").trim();
    if (!trimmed || trimmed === oldName) return;
    setExercicios((prev) => {
      // evita colisão com dia existente
      if (prev.some((e) => e.dia_semana === trimmed)) {
        toast.error(`Já existe um dia chamado "${trimmed}".`);
        return prev;
      }
      return prev.map((e) => (e.dia_semana === oldName ? { ...e, dia_semana: trimmed } : e));
    });
  };
  // Move um dia inteiro para outra posição na semana (1 = primeiro)
  const moveDiaPara = (dia: string, novaPos: number) => {
    setExercicios((prev) => {
      const ordem = [...new Set(prev.map((e) => e.dia_semana))];
      const idx = ordem.indexOf(dia);
      const alvo = Math.max(0, Math.min(ordem.length - 1, novaPos - 1));
      if (idx < 0 || alvo === idx) return prev;
      ordem.splice(alvo, 0, ordem.splice(idx, 1)[0]);
      return ordem.flatMap((d) => prev.filter((e) => e.dia_semana === d));
    });
  };
  const reindexOrdem = (list: ExercicioPrescrito[]) => {
    const counters: Record<string, number> = {};
    return list.map((e) => {
      const ord = counters[e.dia_semana] ?? 0;
      counters[e.dia_semana] = ord + 1;
      return { ...e, ordem: ord };
    });
  };
  const addEx = (dia: string) => {
    setExercicios((prev) => {
      const novo: ExercicioPrescrito = {
        dia_semana: dia,
        ordem: 0,
        exercicio: "",
        series: "3",
        repeticoes: "10-12",
        observacao: "",
      };
      const firstIdx = prev.findIndex((e) => e.dia_semana === dia);
      const next = [...prev];
      if (firstIdx === -1) next.push(novo);
      else next.splice(firstIdx, 0, novo);
      return reindexOrdem(next);
    });
  };
  const moveEx = (globalIdx: number, dir: -1 | 1) => {
    setExercicios((prev) => {
      const item = prev[globalIdx];
      if (!item) return prev;
      const sameDayIdx = prev
        .map((e, i) => ({ e, i }))
        .filter(({ e }) => e.dia_semana === item.dia_semana)
        .map(({ i }) => i);
      const pos = sameDayIdx.indexOf(globalIdx);
      const targetPos = pos + dir;
      if (targetPos < 0 || targetPos >= sameDayIdx.length) return prev;
      const swapWith = sameDayIdx[targetPos];
      const next = [...prev];
      [next[globalIdx], next[swapWith]] = [next[swapWith], next[globalIdx]];
      return reindexOrdem(next);
    });
  };
  // Move direto para uma posição (1-based) dentro do mesmo dia
  const moveExToPos = (globalIdx: number, novaPos1: number) => {
    setExercicios((prev) => {
      const item = prev[globalIdx];
      if (!item) return prev;
      const sameDayIdx = prev
        .map((e, i) => ({ e, i }))
        .filter(({ e }) => e.dia_semana === item.dia_semana)
        .map(({ i }) => i);
      const total = sameDayIdx.length;
      const target = Math.min(Math.max(novaPos1, 1), total) - 1;
      const pos = sameDayIdx.indexOf(globalIdx);
      if (target === pos) return prev;
      // reordena apenas os itens do dia, mantendo as posições globais ocupadas
      const dayItems = sameDayIdx.map((i) => prev[i]);
      const [moved] = dayItems.splice(pos, 1);
      dayItems.splice(target, 0, moved);
      const next = [...prev];
      sameDayIdx.forEach((globalPos, k) => {
        next[globalPos] = dayItems[k];
      });
      return reindexOrdem(next);
    });
  };


  const suggestionsForDia = (dia: string) => {
    const tokens = tokensMusculares(dia);
    if (tokens.length === 0) return biblioteca;
    return biblioteca.filter((b) => {
      const hay = normalizarTexto(`${b.grupo_muscular} ${b.nome}`);
      return tokens.some((t) => hay.includes(t));
    });
  };

  const dias = [...new Set(exercicios.map((e) => e.dia_semana))];

  const baixarPlanilhaPdf = async () => {
    if (exercicios.length === 0) {
      toast.error("Gere ou adicione exercícios antes de baixar a planilha.");
      return;
    }
    const PRIMARY = getTenantPrimaryRgb(tenant);
    const doc = new jsPDF({ unit: "mm", format: "a4" });
    const pageW = doc.internal.pageSize.getWidth();
    const pageHTotal = doc.internal.pageSize.getHeight();

    const alunoNome = alunos.find((a) => a.id === alunoId)?.nome_completo || null;
    const logo = await loadImageDataUrl(tenant?.logo_url);

    // Fundo claro (legível) com faixa vermelha lateral em todas as páginas
    const paintPageBackground = () => {
      doc.setFillColor(255, 255, 255);
      doc.rect(0, 0, pageW, pageHTotal, "F");
      // Faixa vermelha vertical (marca)
      doc.setFillColor(PRIMARY[0], PRIMARY[1], PRIMARY[2]);
      doc.rect(0, 0, 4, pageHTotal, "F");
    };
    paintPageBackground();

    // ==== HERO CINEMATOGRÁFICO (faixa preta topo) ====
    const heroH = 44;
    doc.setFillColor(15, 15, 15);
    doc.rect(4, 0, pageW - 4, heroH, "F");

    let heroX = 12;
    if (logo) {
      const targetH = 14;
      const ratio = logo.w / logo.h || 1;
      const targetW = Math.min(targetH * ratio, 30);
      try {
        const fmt = logo.dataUrl.startsWith("data:image/png") ? "PNG" : "JPEG";
        doc.addImage(logo.dataUrl, fmt, heroX, 8, targetW, targetH);
        heroX += targetW + 6;
      } catch {}
    }
    // Tag "UM ORIGINAL <TENANT>"
    const marcaNome = (tenant?.nome || "").toUpperCase() || "ALPHA COACH";
    const tagTexto = `UM ORIGINAL ${marcaNome}`;
    doc.setFont("helvetica", "bold");
    doc.setFontSize(7);
    const tagW = Math.max(34, doc.getTextWidth(tagTexto) + 6);
    doc.setFillColor(PRIMARY[0], PRIMARY[1], PRIMARY[2]);
    doc.rect(heroX, 8, tagW, 5, "F");
    doc.setTextColor(255, 255, 255);
    doc.text(tagTexto, heroX + tagW / 2, 11.5, { align: "center" });

    doc.setTextColor(255, 255, 255);
    doc.setFontSize(24);
    doc.text("PLANILHA DE TREINO", heroX, 24);

    doc.setFont("helvetica", "normal");
    doc.setFontSize(9);
    doc.setTextColor(200, 200, 200);
    doc.text(`METODOLOGIA ${marcaNome}  •  TEMPORADA 2026`, heroX, 30);

    // Linha divisor + atleta / coach
    doc.setDrawColor(PRIMARY[0], PRIMARY[1], PRIMARY[2]);
    doc.setLineWidth(0.4);
    doc.line(heroX, 33, pageW - 12, 33);
    doc.setTextColor(255, 255, 255);
    doc.setFont("helvetica", "bold");
    doc.setFontSize(10);
    doc.text((alunoNome || "ATLETA").toUpperCase(), heroX, 39);
    if (tenant?.nome) {
      doc.setTextColor(200, 200, 200);
      doc.setFont("helvetica", "normal");
      doc.setFontSize(8);
      doc.text(`COACH ${tenant.nome.toUpperCase()}`, pageW - 12, 39, { align: "right" });
    }

    let y = heroH + 6;

    // ==== METADATA PILLS ====
    const pills: string[] = [];
    if (perfil.objetivo) pills.push(String(perfil.objetivo).toUpperCase());
    if (nivel) pills.push(String(nivel).toUpperCase());
    if (perfil.frequencia_semanal) pills.push(`${perfil.frequencia_semanal}X/SEMANA`);
    if (pills.length) {
      let px = 14;
      doc.setFontSize(9);
      doc.setFont("helvetica", "bold");
      pills.forEach((p) => {
        const w = doc.getTextWidth(p) + 8;
        doc.setFillColor(20, 20, 20);
        doc.setDrawColor(PRIMARY[0], PRIMARY[1], PRIMARY[2]);
        doc.setLineWidth(0.3);
        doc.roundedRect(px, y, w, 6.5, 1.5, 1.5, "FD");
        doc.setTextColor(255, 255, 255);
        doc.text(p, px + w / 2, y + 4.4, { align: "center" });
        px += w + 3;
      });
      y += 12;
    }
    doc.setTextColor(20, 20, 20);

    // Compacta "2x Série de Aquecimento + 1x Série de Ajuste + 2x Série de Trabalho" → "2 AQ · 1 AJ · 2 TR"
    const compactSeries = (raw: string) => {
      if (!raw) return "—";
      const parts = raw.split(/\s*\+\s*/);
      const abbr = parts.map((p) => {
        const m = p.match(/(\d+)\s*x?\s*S[ée]rie[s]?\s*(?:de\s*)?(\w+)/i);
        if (!m) return p.trim();
        const n = m[1];
        const tipo = m[2].toLowerCase();
        if (tipo.startsWith("aque")) return `${n} AQ`;
        if (tipo.startsWith("ajus")) return `${n} AJ`;
        if (tipo.startsWith("trab")) return `${n} TR`;
        return `${n} ${tipo.slice(0, 2).toUpperCase()}`;
      });
      return abbr.join(" · ");
    };

    // Limpa siglas (PSE, NA, N/A), numerações soltas e ruído das observações
    const limparObs = (raw: string) => {
      if (!raw) return "";
      return raw
        .replace(/\bPSE\b\s*:?\s*\d+(?:\s*[-–—aà]\s*\d+)?\.?/gi, "")
        .replace(/\bPSE\b\s*:?/gi, "")
        .replace(/\bN\s*\/?\s*A\b\s*:?/gi, "")
        .replace(/(?:^|[\s,;·•-])\d+[\.)](?=\s|$)/g, " ")
        .replace(/^\s*(?:[-–—aà]\s*)?\d+\.?\s*/i, "")
        .replace(/\s{2,}/g, " ")
        .replace(/^[\s,;·•\-.]+|[\s,;·•\-.]+$/g, "")
        .trim();
    };

    const limparObsPontoFraco = (raw: string) => {
      const obs = limparObs(raw)
        .replace(/^\(?\s*obs\s*:?\s*/i, "")
        .replace(/[()]/g, "")
        .trim();

      const match = obs.match(/^ponto\s+fraco\s*[:\-–—]\s*(.+)$/i);
      if (!match) return "";

      const detalhe = limparObs(match[1])
        .replace(/^(?:ponto\s+fraco\s*)+/i, "")
        .replace(/^[\s:;,.\-–—]+|[\s:;,.\-–—]+$/g, "")
        .trim();

      if (!detalhe || detalhe.length < 3) return "";
      return `PONTO FRACO: ${detalhe.toUpperCase()}`;
    };

    const normalizarVideoPdfUrl = (raw: string | null | undefined) => {
      const value = raw?.trim();
      if (!value) return null;

      const ytId = extractYouTubeId(value);
      if (ytId) return `https://www.youtube.com/watch?v=${encodeURIComponent(ytId)}`;

      const withProtocol = value.startsWith("//")
        ? `https:${value}`
        : /^[a-z][a-z0-9+.-]*:\/\//i.test(value)
          ? value
          : `https://${value.replace(/^\/+/, "")}`;

      try {
        const parsed = new URL(withProtocol);
        if (parsed.protocol !== "https:" && parsed.protocol !== "http:") return null;
        return parsed.toString();
      } catch {
        return null;
      }
    };

    const videoUrlDoExercicio = (nomeExercicio: string) => {
      const alvo = normalizarTexto(nomeExercicio);
      if (!alvo) return null;
      const match = biblioteca.find((b) => normalizarTexto(b.nome || "") === alvo)
        || biblioteca.find((b) => {
          const nome = normalizarTexto(b.nome || "");
          return nome && (alvo.includes(nome) || nome.includes(alvo));
        });
      return normalizarVideoPdfUrl(match?.video_coach_url || match?.video_url || null);
    };

    dias.forEach((dia, diaIdx) => {
      if (y > 245) { doc.addPage(); paintPageBackground(); y = 20; }
      const exsDia = exercicios.filter((e) => e.dia_semana === dia).sort((a, b) => a.ordem - b.ordem);

      // Junta observações do grupo (dedup) — só aparece se o coach escreveu "ponto fraco"
      const obsGrupo = Array.from(
        new Set(
          exsDia
            .map((ex) => limparObsPontoFraco(ex.observacao || ""))
            .filter((o) => o.length > 0)
            .map((o) => o.toUpperCase())
        )
      ).join(" • ");

      // ==== BANNER EPISÓDIO (preto sobre fundo claro) ====
      // Título ocupa a linha 1; OBS (ponto fraco), se existir, vai em linha 2 para não sobrepor
      const bannerH = obsGrupo ? 20 : 14;
      doc.setFillColor(15, 15, 15);
      doc.rect(14, y, pageW - 28, bannerH, "F");
      // Faixa vermelha lateral
      doc.setFillColor(PRIMARY[0], PRIMARY[1], PRIMARY[2]);
      doc.rect(14, y, 2.5, bannerH, "F");
      // EP tag
      doc.setFillColor(PRIMARY[0], PRIMARY[1], PRIMARY[2]);
      doc.roundedRect(19, y + 3, 14, 5.5, 1, 1, "F");
      doc.setTextColor(255, 255, 255);
      doc.setFont("helvetica", "bold");
      doc.setFontSize(7);
      doc.text(`EP ${String(diaIdx + 1).padStart(2, "0")}`, 26, y + 6.8, { align: "center" });
      // Título do dia
      doc.setTextColor(255, 255, 255);
      doc.setFont("helvetica", "bold");
      doc.setFontSize(13);
      doc.text(dia.toUpperCase(), 36, y + 8.2);
      // Observação (ponto fraco) em linha própria abaixo do título — evita sobreposição
      if (obsGrupo) {
        doc.setTextColor(255, 90, 90);
        doc.setFont("helvetica", "bold");
        doc.setFontSize(7.5);
        const obsMaxW = pageW - 28 - 8; // margens internas do banner
        const obsLinhas = doc.splitTextToSize(`OBS: ${obsGrupo}`, obsMaxW) as string[];
        doc.text(obsLinhas[0], 19, y + 15.5);
      }
      y += bannerH + 1;

      const rowLinks: (string | null)[] = exsDia.map((ex) => videoUrlDoExercicio(ex.exercicio));
      autoTable(doc, {
        startY: y,
        head: [["EXERCÍCIO", "SÉRIES", "REPS", "VÍDEO"]],
        body: exsDia.map((ex, i) => [
          ex.exercicio,
          compactSeries(ex.series),
          ex.repeticoes,
          rowLinks[i] ? "VIDEO" : "—",
        ]),
        theme: "grid",
        styles: {
          fontSize: 11,
          cellPadding: { top: 3.2, bottom: 3.2, left: 4, right: 4 },
          font: "helvetica",
          lineColor: [220, 220, 220],
          lineWidth: 0.15,
          textColor: [25, 25, 25],
          fillColor: [255, 255, 255],
        },
        alternateRowStyles: { fillColor: [245, 245, 245] },
        headStyles: {
          fillColor: [PRIMARY[0], PRIMARY[1], PRIMARY[2]],
          textColor: 255,
          fontStyle: "bold",
          fontSize: 10.5,
          halign: "left",
          cellPadding: { top: 3.2, bottom: 3.2, left: 4, right: 4 },
        },
        columnStyles: {
          0: { cellWidth: "auto", fontStyle: "bold", textColor: [15, 15, 15] },
          1: { cellWidth: 32, halign: "center", fontStyle: "bold", textColor: [PRIMARY[0], PRIMARY[1], PRIMARY[2]] },
          2: { cellWidth: 22, halign: "center", textColor: [40, 40, 40] },
          3: { cellWidth: 26, halign: "center" },
        },
        margin: { left: 14, right: 14 },
        didDrawPage: (data) => {
          // Só pinta fundo se for uma nova página gerada pelo autoTable
          if (data.pageNumber > 1 && data.cursor?.y != null && data.cursor.y < 20) {
            paintPageBackground();
          }
        },
        didDrawCell: (data) => {
          if (data.section === "body" && data.column.index === 3) {
            const url = rowLinks[data.row.index];
            if (url) {
              doc.setFillColor(PRIMARY[0], PRIMARY[1], PRIMARY[2]);
              doc.roundedRect(data.cell.x + 1, data.cell.y + 1.2, data.cell.width - 2, data.cell.height - 2.4, 1.4, 1.4, "F");
              doc.setTextColor(255, 255, 255);
              doc.setFont("helvetica", "bold");
              doc.setFontSize(10);
              const cx = data.cell.x + data.cell.width / 2;
              const cy = data.cell.y + data.cell.height / 2 + 1.4;
              doc.text("VIDEO", cx, cy, { align: "center" });
              (doc as any).link(data.cell.x - 0.5, data.cell.y - 0.5, data.cell.width + 1, data.cell.height + 1, { url });
            }
          }
        },
        willDrawCell: (data) => {
          if (data.section === "body" && data.column.index === 3 && rowLinks[data.row.index]) {
            data.cell.text = [""];
          }
        },
      });
      y = (doc as any).lastAutoTable.finalY + 8;
    });

    // Legenda das abreviações — card claro com faixa vermelha
    if (y > 258) { doc.addPage(); paintPageBackground(); y = 20; }
    doc.setFillColor(250, 250, 250);
    doc.setDrawColor(220, 220, 220);
    doc.setLineWidth(0.2);
    doc.roundedRect(14, y - 4, pageW - 28, 12, 1.5, 1.5, "FD");
    doc.setFillColor(PRIMARY[0], PRIMARY[1], PRIMARY[2]);
    doc.rect(14, y - 4, 2, 12, "F");
    doc.setFont("helvetica", "bold");
    doc.setFontSize(11);
    doc.setTextColor(PRIMARY[0], PRIMARY[1], PRIMARY[2]);
    doc.text("LEGENDA", 19, y + 1);
    doc.setFont("helvetica", "bold");
    doc.setTextColor(25, 25, 25);
    doc.setFontSize(11);
    doc.text("AQ = Aquecimento   ·   AJ = Ajuste   ·   TR = Trabalho (até a falha técnica)", 45, y + 1);
    y += 12;

    if (cardio) {
      if (y > 258) { doc.addPage(); paintPageBackground(); y = 20; }
      doc.setFillColor(250, 250, 250);
      doc.setDrawColor(220, 220, 220);
      doc.roundedRect(14, y, pageW - 28, 18, 1.5, 1.5, "FD");
      doc.setFillColor(PRIMARY[0], PRIMARY[1], PRIMARY[2]);
      doc.rect(14, y, 2, 18, "F");
      doc.setFont("helvetica", "bold");
      doc.setFontSize(9);
      doc.setTextColor(PRIMARY[0], PRIMARY[1], PRIMARY[2]);
      doc.text("CARDIO SUGERIDO", 19, y + 5);
      doc.setFont("helvetica", "normal");
      doc.setFontSize(10.5);
      doc.setTextColor(25, 25, 25);
      const lines = doc.splitTextToSize(cardio, pageW - 40);
      doc.text(lines, 19, y + 11);
      y += 22;
    }

    // Rodapé discreto (marca d'água da plataforma) em todas as páginas
    const pageH = doc.internal.pageSize.getHeight();
    const totalPages = (doc as any).internal.getNumberOfPages();
    for (let p = 1; p <= totalPages; p++) {
      doc.setPage(p);
      doc.setFillColor(PRIMARY[0], PRIMARY[1], PRIMARY[2]);
      doc.rect(0, pageH - 12, pageW, 12, "F");
      doc.setTextColor(255, 255, 255);
      doc.setFont("helvetica", "normal");
      doc.setFontSize(6);
      doc.text("Gerado via Alpha Coach Pro", 5, pageH - 4.5);
      doc.setFontSize(7.5);
      doc.setFont("helvetica", "bold");
      doc.text(`${p}/${totalPages}`, pageW - 5, pageH - 4.5, { align: "right" });
    }

    doc.save(`planilha_treino_${Date.now()}.pdf`);
    toast.success("Planilha baixada em PDF!");
  };

  // ============================================================
  // VERSÃO NETFLIX DARK — planilha em fundo preto, extensão do app
  // ============================================================
  const baixarPlanilhaPdfDark = async () => {
    if (exercicios.length === 0) {
      toast.error("Gere ou adicione exercícios antes de baixar a planilha.");
      return;
    }
    const PRIMARY = getTenantPrimaryRgb(tenant);
    const doc = new jsPDF({ unit: "mm", format: "a4" });
    const pageW = doc.internal.pageSize.getWidth();
    const pageHTotal = doc.internal.pageSize.getHeight();

    const alunoNome = alunos.find((a) => a.id === alunoId)?.nome_completo || null;
    const logo = await loadImageDataUrl(tenant?.logo_url);

    // Pinta fundo preto + faixa vermelha lateral (chamado ANTES de qualquer conteúdo em cada página)
    const paintDarkBg = () => {
      doc.setFillColor(8, 8, 10);
      doc.rect(0, 0, pageW, pageHTotal, "F");
      doc.setFillColor(PRIMARY[0], PRIMARY[1], PRIMARY[2]);
      doc.rect(0, 0, 4, pageHTotal, "F");
    };
    paintDarkBg();

    // ==== HERO CINEMATOGRÁFICO ====
    const heroH = 46;
    // Sombreamento sutil no topo
    doc.setFillColor(20, 20, 24);
    doc.rect(4, 0, pageW - 4, heroH, "F");
    // Linha vermelha embaixo do hero
    doc.setFillColor(PRIMARY[0], PRIMARY[1], PRIMARY[2]);
    doc.rect(4, heroH, pageW - 4, 0.6, "F");

    let heroX = 12;
    if (logo) {
      const targetH = 14;
      const ratio = logo.w / logo.h || 1;
      const targetW = Math.min(targetH * ratio, 30);
      try {
        const fmt = logo.dataUrl.startsWith("data:image/png") ? "PNG" : "JPEG";
        doc.addImage(logo.dataUrl, fmt, heroX, 8, targetW, targetH);
        heroX += targetW + 6;
      } catch {}
    }
    // Tag ORIGINAL
    const marcaNome = (tenant?.nome || "").toUpperCase() || "ALPHA COACH";
    const tagTexto = `UM ORIGINAL ${marcaNome}`;
    doc.setFont("helvetica", "bold");
    doc.setFontSize(7);
    const tagW = Math.max(34, doc.getTextWidth(tagTexto) + 6);
    doc.setFillColor(PRIMARY[0], PRIMARY[1], PRIMARY[2]);
    doc.rect(heroX, 8, tagW, 5, "F");
    doc.setTextColor(255, 255, 255);
    doc.text(tagTexto, heroX + tagW / 2, 11.5, { align: "center" });

    doc.setTextColor(255, 255, 255);
    doc.setFontSize(24);
    doc.text("PLANILHA DE TREINO", heroX, 24);

    doc.setFont("helvetica", "normal");
    doc.setFontSize(9);
    doc.setTextColor(200, 200, 200);
    doc.text(`METODOLOGIA ${marcaNome}  •  TEMPORADA 2026`, heroX, 30);

    doc.setDrawColor(PRIMARY[0], PRIMARY[1], PRIMARY[2]);
    doc.setLineWidth(0.4);
    doc.line(heroX, 33, pageW - 12, 33);
    doc.setTextColor(255, 255, 255);
    doc.setFont("helvetica", "bold");
    doc.setFontSize(10);
    doc.text((alunoNome || "ATLETA").toUpperCase(), heroX, 39);
    if (tenant?.nome) {
      doc.setTextColor(200, 200, 200);
      doc.setFont("helvetica", "normal");
      doc.setFontSize(8);
      doc.text(`COACH ${tenant.nome.toUpperCase()}`, pageW - 12, 39, { align: "right" });
    }

    let y = heroH + 8;

    // Pills de metadata
    const pills: string[] = [];
    if (perfil.objetivo) pills.push(String(perfil.objetivo).toUpperCase());
    if (nivel) pills.push(String(nivel).toUpperCase());
    if (perfil.frequencia_semanal) pills.push(`${perfil.frequencia_semanal}X/SEMANA`);
    if (pills.length) {
      let px = 14;
      doc.setFontSize(9);
      doc.setFont("helvetica", "bold");
      pills.forEach((p) => {
        const w = doc.getTextWidth(p) + 8;
        doc.setFillColor(24, 24, 28);
        doc.setDrawColor(PRIMARY[0], PRIMARY[1], PRIMARY[2]);
        doc.setLineWidth(0.3);
        doc.roundedRect(px, y, w, 6.5, 1.5, 1.5, "FD");
        doc.setTextColor(255, 255, 255);
        doc.text(p, px + w / 2, y + 4.4, { align: "center" });
        px += w + 3;
      });
      y += 12;
    }

    const compactSeries = (raw: string) => {
      if (!raw) return "—";
      const parts = raw.split(/\s*\+\s*/);
      const abbr = parts.map((p) => {
        const m = p.match(/(\d+)\s*x?\s*S[ée]rie[s]?\s*(?:de\s*)?(\w+)/i);
        if (!m) return p.trim();
        const n = m[1];
        const tipo = m[2].toLowerCase();
        if (tipo.startsWith("aque")) return `${n} AQ`;
        if (tipo.startsWith("ajus")) return `${n} AJ`;
        if (tipo.startsWith("trab")) return `${n} TR`;
        return `${n} ${tipo.slice(0, 2).toUpperCase()}`;
      });
      return abbr.join(" · ");
    };

    const limparObs = (raw: string) => {
      if (!raw) return "";
      return raw
        .replace(/\bPSE\b\s*:?\s*\d+(?:\s*[-–—aà]\s*\d+)?\.?/gi, "")
        .replace(/\bPSE\b\s*:?/gi, "")
        .replace(/\bN\s*\/?\s*A\b\s*:?/gi, "")
        .replace(/(?:^|[\s,;·•-])\d+[\.)](?=\s|$)/g, " ")
        .replace(/^\s*(?:[-–—aà]\s*)?\d+\.?\s*/i, "")
        .replace(/\s{2,}/g, " ")
        .replace(/^[\s,;·•\-.]+|[\s,;·•\-.]+$/g, "")
        .trim();
    };
    const limparObsPontoFraco = (raw: string) => {
      const obs = limparObs(raw)
        .replace(/^\(?\s*obs\s*:?\s*/i, "")
        .replace(/[()]/g, "")
        .trim();
      const match = obs.match(/^ponto\s+fraco\s*[:\-–—]\s*(.+)$/i);
      if (!match) return "";
      const detalhe = limparObs(match[1])
        .replace(/^(?:ponto\s+fraco\s*)+/i, "")
        .replace(/^[\s:;,.\-–—]+|[\s:;,.\-–—]+$/g, "")
        .trim();
      if (!detalhe || detalhe.length < 3) return "";
      return `PONTO FRACO: ${detalhe.toUpperCase()}`;
    };
    const normalizarVideoPdfUrl = (raw: string | null | undefined) => {
      const value = raw?.trim();
      if (!value) return null;
      const ytId = extractYouTubeId(value);
      if (ytId) return `https://www.youtube.com/watch?v=${encodeURIComponent(ytId)}`;
      const withProtocol = value.startsWith("//")
        ? `https:${value}`
        : /^[a-z][a-z0-9+.-]*:\/\//i.test(value) ? value : `https://${value.replace(/^\/+/, "")}`;
      try {
        const parsed = new URL(withProtocol);
        if (parsed.protocol !== "https:" && parsed.protocol !== "http:") return null;
        return parsed.toString();
      } catch { return null; }
    };
    const videoUrlDoExercicio = (nomeExercicio: string) => {
      const alvo = normalizarTexto(nomeExercicio);
      if (!alvo) return null;
      const match = biblioteca.find((b) => normalizarTexto(b.nome || "") === alvo)
        || biblioteca.find((b) => {
          const nome = normalizarTexto(b.nome || "");
          return nome && (alvo.includes(nome) || nome.includes(alvo));
        });
      return normalizarVideoPdfUrl(match?.video_coach_url || match?.video_url || null);
    };

    dias.forEach((dia, diaIdx) => {
      if (y > 245) { doc.addPage(); paintDarkBg(); y = 20; }
      const exsDia = exercicios.filter((e) => e.dia_semana === dia).sort((a, b) => a.ordem - b.ordem);

      const obsGrupo = Array.from(
        new Set(
          exsDia.map((ex) => limparObsPontoFraco(ex.observacao || "")).filter((o) => o.length > 0).map((o) => o.toUpperCase())
        )
      ).join(" • ");

      // Banner episódio Netflix (grafite) — OBS em linha 2 para não sobrepor o título
      const bannerH = obsGrupo ? 20 : 14;
      doc.setFillColor(22, 22, 26);
      doc.rect(14, y, pageW - 28, bannerH, "F");
      doc.setFillColor(PRIMARY[0], PRIMARY[1], PRIMARY[2]);
      doc.rect(14, y, 2.5, bannerH, "F");
      doc.setFillColor(PRIMARY[0], PRIMARY[1], PRIMARY[2]);
      doc.roundedRect(19, y + 3, 14, 5.5, 1, 1, "F");
      doc.setTextColor(255, 255, 255);
      doc.setFont("helvetica", "bold");
      doc.setFontSize(7);
      doc.text(`EP ${String(diaIdx + 1).padStart(2, "0")}`, 26, y + 6.8, { align: "center" });
      doc.setTextColor(255, 255, 255);
      doc.setFont("helvetica", "bold");
      doc.setFontSize(13);
      doc.text(dia.toUpperCase(), 36, y + 8.2);
      if (obsGrupo) {
        doc.setTextColor(255, 90, 90);
        doc.setFont("helvetica", "bold");
        doc.setFontSize(7.5);
        const obsMaxW = pageW - 28 - 8;
        const obsLinhas = doc.splitTextToSize(`OBS: ${obsGrupo}`, obsMaxW) as string[];
        doc.text(obsLinhas[0], 19, y + 15.5);
      }
      y += bannerH + 1;

      const rowLinks: (string | null)[] = exsDia.map((ex) => videoUrlDoExercicio(ex.exercicio));
      autoTable(doc, {
        startY: y,
        head: [["EXERCÍCIO", "SÉRIES", "REPS", "VÍDEO"]],
        body: exsDia.map((ex, i) => [
          ex.exercicio,
          compactSeries(ex.series),
          ex.repeticoes,
          rowLinks[i] ? "VIDEO" : "—",
        ]),
        theme: "grid",
        styles: {
          fontSize: 11,
          cellPadding: { top: 3.2, bottom: 3.2, left: 4, right: 4 },
          font: "helvetica",
          lineColor: [40, 40, 44],
          lineWidth: 0.15,
          textColor: [235, 235, 235],
          fillColor: [22, 22, 26],
        },
        alternateRowStyles: { fillColor: [30, 30, 34] },
        headStyles: {
          fillColor: [PRIMARY[0], PRIMARY[1], PRIMARY[2]],
          textColor: 255,
          fontStyle: "bold",
          fontSize: 10.5,
          halign: "left",
          cellPadding: { top: 3.2, bottom: 3.2, left: 4, right: 4 },
        },
        columnStyles: {
          0: { cellWidth: "auto", fontStyle: "bold", textColor: [255, 255, 255] },
          1: { cellWidth: 32, halign: "center", fontStyle: "bold", textColor: [PRIMARY[0], PRIMARY[1], PRIMARY[2]] },
          2: { cellWidth: 22, halign: "center", textColor: [230, 230, 230] },
          3: { cellWidth: 26, halign: "center" },
        },
        margin: { left: 14, right: 14 },
        // willDrawPage roda ANTES do conteúdo — garante fundo preto em novas páginas sem cobrir células
        willDrawPage: (data) => {
          if (data.pageNumber > 1) paintDarkBg();
        },
        didDrawCell: (data) => {
          if (data.section === "body" && data.column.index === 3) {
            const url = rowLinks[data.row.index];
            if (url) {
              doc.setFillColor(PRIMARY[0], PRIMARY[1], PRIMARY[2]);
              doc.roundedRect(data.cell.x + 1, data.cell.y + 1.2, data.cell.width - 2, data.cell.height - 2.4, 1.4, 1.4, "F");
              doc.setTextColor(255, 255, 255);
              doc.setFont("helvetica", "bold");
              doc.setFontSize(10);
              const cx = data.cell.x + data.cell.width / 2;
              const cy = data.cell.y + data.cell.height / 2 + 1.4;
              doc.text("VIDEO", cx, cy, { align: "center" });
              (doc as any).link(data.cell.x - 0.5, data.cell.y - 0.5, data.cell.width + 1, data.cell.height + 1, { url });
            }
          }
        },
        willDrawCell: (data) => {
          if (data.section === "body" && data.column.index === 3 && rowLinks[data.row.index]) {
            data.cell.text = [""];
          }
        },
      });
      y = (doc as any).lastAutoTable.finalY + 8;
    });

    // Legenda dark
    if (y > 258) { doc.addPage(); paintDarkBg(); y = 20; }
    doc.setFillColor(22, 22, 26);
    doc.setDrawColor(50, 50, 54);
    doc.setLineWidth(0.2);
    doc.roundedRect(14, y - 4, pageW - 28, 12, 1.5, 1.5, "FD");
    doc.setFillColor(PRIMARY[0], PRIMARY[1], PRIMARY[2]);
    doc.rect(14, y - 4, 2, 12, "F");
    doc.setFont("helvetica", "bold");
    doc.setFontSize(11);
    doc.setTextColor(PRIMARY[0], PRIMARY[1], PRIMARY[2]);
    doc.text("LEGENDA", 19, y + 1);
    doc.setFont("helvetica", "bold");
    doc.setTextColor(240, 240, 240);
    doc.setFontSize(11);
    doc.text("AQ = Aquecimento   ·   AJ = Ajuste   ·   TR = Trabalho (até a falha técnica)", 45, y + 1);
    y += 12;

    if (cardio) {
      if (y > 258) { doc.addPage(); paintDarkBg(); y = 20; }
      doc.setFillColor(22, 22, 26);
      doc.setDrawColor(50, 50, 54);
      doc.roundedRect(14, y, pageW - 28, 18, 1.5, 1.5, "FD");
      doc.setFillColor(PRIMARY[0], PRIMARY[1], PRIMARY[2]);
      doc.rect(14, y, 2, 18, "F");
      doc.setFont("helvetica", "bold");
      doc.setFontSize(9);
      doc.setTextColor(PRIMARY[0], PRIMARY[1], PRIMARY[2]);
      doc.text("CARDIO SUGERIDO", 19, y + 5);
      doc.setFont("helvetica", "normal");
      doc.setFontSize(10.5);
      doc.setTextColor(240, 240, 240);
      const lines = doc.splitTextToSize(cardio, pageW - 40);
      doc.text(lines, 19, y + 11);
      y += 22;
    }

    // Rodapé discreto (marca d'água da plataforma) em todas as páginas
    const pageH = doc.internal.pageSize.getHeight();
    const totalPages = (doc as any).internal.getNumberOfPages();
    for (let p = 1; p <= totalPages; p++) {
      doc.setPage(p);
      doc.setFillColor(PRIMARY[0], PRIMARY[1], PRIMARY[2]);
      doc.rect(0, pageH - 12, pageW, 12, "F");
      doc.setTextColor(255, 255, 255);
      doc.setFont("helvetica", "normal");
      doc.setFontSize(6);
      doc.text("Gerado via Alpha Coach Pro", 5, pageH - 4.5);
      doc.setFontSize(7.5);
      doc.setFont("helvetica", "bold");
      doc.text(`${p}/${totalPages}`, pageW - 5, pageH - 4.5, { align: "right" });
    }

    doc.save(`planilha_treino_netflix_${Date.now()}.pdf`);
    toast.success("Planilha Netflix baixada em PDF!");
  };





  return (
    <div className="min-h-screen bg-black text-white">
      <header className="border-b border-white/10 px-3 sm:px-6 py-3 sm:py-4 flex items-center justify-between sticky top-0 bg-black/95 backdrop-blur z-10">
        <div className="flex items-center gap-2 sm:gap-3 min-w-0">
          <AdminBackButton to={slug ? (alunoId ? `/${slug}/admin/atleta/${alunoId}` : `/${slug}/admin/atletas`) : "/site/admin/treinos"} />
          <h1 className="font-display text-base sm:text-2xl truncate">MONTAR TREINO</h1>
          <span className="shrink-0 text-[9px] sm:text-[10px] px-1.5 sm:px-2 py-0.5 rounded bg-primary/20 text-primary uppercase font-bold tracking-wider border border-primary/30">IA Coach</span>
        </div>
      </header>

      <main className="max-w-6xl mx-auto p-3 sm:p-6 space-y-4 sm:space-y-6 pb-24">
        {/* Selecionar aluno */}
        <div className="bg-black/40 border border-white/10 rounded-2xl p-3 sm:p-5 shadow-2xl backdrop-blur-sm">
          <Label>Aluno</Label>
          <select
            value={alunoId}
            onChange={(e) => {
              const selected = alunos.find((a) => a.id === e.target.value);
              setIsAvulso(!!selected?.avulso);
              setAlunoId(e.target.value);
            }}
            className="w-full mt-2 bg-secondary border border-border rounded-lg px-3 py-2 text-sm"
          >
            <option value="">— selecione —</option>
            {alunos.map((a) => (
              <option key={a.id} value={a.id}>{a.nome_completo || a.email}</option>
            ))}
          </select>
        </div>

        {alunoId && (
          <>
            {/* Perfil */}
            <div className="bg-black/40 border border-white/10 rounded-2xl p-3 sm:p-5 shadow-2xl backdrop-blur-sm space-y-4">
              <div className="flex items-center justify-between flex-wrap gap-2">
                <div className="min-w-0">
                  <p className="text-[10px] font-bold uppercase tracking-widest text-primary">Atleta selecionado</p>
                  <h2 className="font-display text-xl truncate">
                    {alunos.find((a) => a.id === alunoId)?.nome_completo || alunos.find((a) => a.id === alunoId)?.email || "Perfil do aluno"}
                  </h2>
                </div>
                <span className="text-xs px-3 py-1 rounded-full bg-primary/15 text-primary uppercase">Nível: {nivel}</span>
              </div>
              <div className="grid md:grid-cols-3 gap-3">
                <div>
                  <Label>Sexo</Label>
                  <select
                    value={perfil.sexo || ""}
                    onChange={(e) => setPerfil({ ...perfil, sexo: e.target.value })}
                    className="w-full mt-1 bg-secondary border border-border rounded-lg px-3 py-2 text-sm"
                  >
                    <option value="">—</option>
                    <option value="masculino">Masculino</option>
                    <option value="feminino">Feminino</option>
                  </select>
                </div>
                <div><Label>Idade</Label><Input type="number" value={perfil.idade ?? ""} onChange={(e) => setPerfil({ ...perfil, idade: e.target.value ? +e.target.value : null })} /></div>
                <div><Label>Objetivo</Label>
                  <select value={perfil.objetivo || ""} onChange={(e) => setPerfil({ ...perfil, objetivo: e.target.value })}
                    className="w-full mt-1 bg-secondary border border-border rounded-lg px-3 py-2 text-sm">
                    {TRAINING_GOALS.map(option => <option key={option.value} value={option.value}>{option.label}</option>)}
                  </select>
                </div>
                <div><Label>Peso (kg)</Label><Input type="number" step="0.1" value={perfil.peso_kg ?? ""} onChange={(e) => setPerfil({ ...perfil, peso_kg: e.target.value ? +e.target.value : null })} /></div>
                <div><Label>Altura (cm)</Label><Input type="number" value={perfil.altura_cm ?? ""} onChange={(e) => setPerfil({ ...perfil, altura_cm: e.target.value ? +e.target.value : null })} /></div>
                <div><Label>BF %</Label><Input type="number" step="0.1" value={perfil.bf_pct ?? ""} onChange={(e) => setPerfil({ ...perfil, bf_pct: e.target.value ? +e.target.value : null })} /></div>
                 <div><Label>Frequência semanal</Label><Input type="number" min={2} max={6} value={perfil.frequencia_semanal ?? ""} onChange={(e) => setPerfil({ ...perfil, frequencia_semanal: e.target.value ? +e.target.value : null })} /></div>
                <div><Label>Pescoço (cm)</Label><Input type="number" value={perfil.pescoco_cm ?? ""} onChange={(e) => setPerfil({ ...perfil, pescoco_cm: e.target.value ? +e.target.value : null })} /></div>
                <div><Label>Cintura (cm)</Label><Input type="number" value={perfil.cintura_cm ?? ""} onChange={(e) => setPerfil({ ...perfil, cintura_cm: e.target.value ? +e.target.value : null })} /></div>
                <div><Label>Quadril (cm)</Label><Input type="number" value={perfil.quadril_cm ?? ""} onChange={(e) => setPerfil({ ...perfil, quadril_cm: e.target.value ? +e.target.value : null })} /></div>
                <div><Label>Tempo de treino</Label>
                  <select value={perfil.tempo_treino || ""} onChange={(e) => setPerfil({ ...perfil, tempo_treino: e.target.value })}
                    className="w-full mt-1 bg-secondary border border-border rounded-lg px-3 py-2 text-sm">
                    <option value="Iniciante">Iniciante (&lt; 1 ano)</option>
                    <option value="Intermediário">Intermediário (1-3 anos)</option>
                    <option value="Avançado">Avançado (3+ anos)</option>
                    <option value="Atleta de Alto Nível">Atleta de Alto Nível (competidor)</option>
                  </select>
                </div>
              </div>
              <div className="grid md:grid-cols-2 gap-3">
                <div>
                  <Label>Lesões (separadas por vírgula)</Label>
                  <Input
                    value={perfil.lesoes.join(", ")}
                    onChange={(e) => setPerfil({ ...perfil, lesoes: e.target.value.split(",").map((s) => s.trim()).filter(Boolean) })}
                    placeholder="ombro, lombar"
                  />
                </div>
                <div>
                  <Label>Limitações</Label>
                  <Input
                    value={perfil.limitacoes.join(", ")}
                    onChange={(e) => setPerfil({ ...perfil, limitacoes: e.target.value.split(",").map((s) => s.trim()).filter(Boolean) })}
                    placeholder="joelho sensível"
                  />
                </div>
              </div>
            </div>

            {/* === ESCOLHA DA DIVISÃO === */}
            <div className="bg-black/40 border border-primary/30 rounded-2xl p-3 sm:p-5 shadow-2xl backdrop-blur-sm space-y-4">
              <div className="flex items-center justify-between">
                <h2 className="font-display text-xl">DIVISÃO DO TREINO</h2>
                <span className="text-[10px] px-2 py-0.5 rounded bg-primary/20 text-primary uppercase font-bold tracking-widest border border-primary/30">
                  {presetsDisponiveis.length} opções p/ {perfil.frequencia_semanal}x · {nivel}
                </span>
              </div>



              {isFight ? (
                <>
                  <div className="space-y-2">
                    <Label className="text-xs uppercase tracking-wider text-muted-foreground">
                      Modalidade do atleta
                    </Label>
                    {usaLutas && lutasReady && lutasAluno.length === 0 && (
                      <p className="text-xs font-semibold text-primary">Este aluno ainda não escolheu as lutas</p>
                    )}
                    <div className="flex flex-wrap gap-2">
                      {(usaLutas && lutasAluno.length > 0
                        ? FIGHT_MODALIDADES.filter((m) => lutasAluno.some((l) => l.modalidade === m.slug))
                        : FIGHT_MODALIDADES
                      ).map((m) => (
                        <button
                          key={m.slug}
                          type="button"
                          onClick={() => setModalidadeLuta(m.slug)}
                          className={`rounded-full border px-3 py-1.5 text-[11px] font-bold uppercase tracking-widest transition-colors ${
                            modalidadeLuta === m.slug
                              ? "border-primary bg-primary/20 text-primary"
                              : "border-white/10 bg-black/40 text-muted-foreground hover:border-primary/50"
                          }`}
                        >
                          {m.label}
                        </button>
                      ))}
                    </div>
                    {usaLutas && lutasReady && (
                      <div className="flex flex-wrap items-center gap-2">
                        {FIGHT_MODALIDADES.some((m) => !lutasAluno.some((l) => l.modalidade === m.slug)) && (
                          <Popover>
                            <PopoverTrigger asChild>
                              <Button type="button" size="sm" variant="outline" className="rounded-none h-8 text-xs">
                                <Plus className="w-3 h-3 mr-1" /> Adicionar luta
                              </Button>
                            </PopoverTrigger>
                            <PopoverContent className="w-48 p-1 rounded-none">
                              {FIGHT_MODALIDADES.filter((m) => !lutasAluno.some((l) => l.modalidade === m.slug)).map((m) => (
                                <button
                                  key={m.slug}
                                  type="button"
                                  onClick={() => void adicionarLuta(m.slug)}
                                  className="block w-full px-3 py-2 text-left text-sm hover:bg-muted"
                                >
                                  {m.label}
                                </button>
                              ))}
                            </PopoverContent>
                          </Popover>
                        )}
                        {lutaSelecionada && (
                          <>
                            <select
                              value={lutaSelecionada.nivel || ""}
                              onChange={(e) => void alterarNivelLuta(e.target.value)}
                              className="h-8 rounded-none border border-input bg-background px-2 text-xs"
                              aria-label="Nível na luta"
                            >
                              <option value="" disabled>Nível…</option>
                              <option value="iniciante">Iniciante</option>
                              <option value="intermediario">Intermediário</option>
                              <option value="avancado">Avançado</option>
                            </select>
                            <Button type="button" size="sm" variant="ghost" className="rounded-none h-8 text-xs text-destructive" onClick={() => void removerLuta()}>
                              <Trash2 className="w-3 h-3 mr-1" /> Remover luta
                            </Button>
                          </>
                        )}
                      </div>
                    )}
                  </div>
                  <p className="text-xs text-muted-foreground">
                    Divisões de preparação física para <strong className="text-foreground">{modalidadeLabel(modalidadeLuta)}</strong> · nível{" "}
                    <strong className="text-foreground">{nivelFight}</strong> ({presetsDisponiveis.length} opções). Ao escolher, os exercícios já vêm
                    prescritos com séries, repetições e <strong className="text-foreground">vídeo de referência</strong> — revise e salve.
                  </p>
                </>
              ) : (
                <p className="text-sm text-foreground/80 leading-relaxed" style={{ fontFamily: "'Inter', system-ui, sans-serif" }}>
                  <strong className="text-foreground">Escolha uma divisão abaixo</strong> ({presetsDisponiveis.length} opções · {perfil.frequencia_semanal}x · {nivel}). A IA gera os exercícios respeitando a divisão escolhida. Você pode renomear os dias depois.
                </p>
              )}

              <div className="grid gap-2.5 sm:grid-cols-2 xl:grid-cols-3">
                {presetsDisponiveis.map((p) => (
                  <DivisaoPresetCard
                    key={p.id}
                    preset={p}
                    selecionado={divisaoSelecionadaId === p.id}
                    gerando={generating && divisaoSelecionadaId === p.id}
                    disabled={generating || perfilLoading}
                    onGerar={() => {
                      if (isFight) {
                        const fp = fightPresets.find((f) => f.id === p.id);
                        if (fp) return void aplicarFightPreset(fp);
                      }
                      prepararGeracaoDaDivisao(p as DivisaoPreset);
                    }}
                  />
                ))}
              </div>



              {divisaoCustom.length > 0 && (
                <div className="space-y-2 pt-2 border-t border-border/40">
                  <Label className="text-xs uppercase tracking-wider text-muted-foreground">
                    Editar nomes dos dias (combinações musculares)
                  </Label>
                  {divisaoCustom.map((dia, i) => (
                    <Input
                      key={i}
                      value={dia}
                      onChange={(e) => {
                        const novo = [...divisaoCustom];
                        novo[i] = e.target.value;
                        setDivisaoCustom(novo);
                        setDivisaoSelecionadaId(""); // marca como customizado
                      }}
                      placeholder={`Dia ${i + 1}`}
                      className="text-sm"
                    />
                  ))}
                </div>
              )}




              {/* === ESTÍMULOS EXTRAS === */}
              <div className="space-y-2 pt-3 border-t border-border/40">

                <Label className="text-xs uppercase tracking-wider text-muted-foreground">
                  Estímulos extras (opcional)
                </Label>
                <p className="text-[11px] text-muted-foreground">Grupos acessórios que a IA vai distribuir nos dias adequados da divisão.</p>
                <div className="flex flex-wrap gap-2">
                  {[
                    "Panturrilha",
                    "Antebraço",
                    "Trapézio",
                    "Ombro Lateral",
                    "Ombro Posterior",
                    "Core / Abdômen",
                    "Glúteo Acessório",
                    "Lombar",
                    "Pescoço",
                  ].map((est) => {
                    const ativo = estimulosExtras.includes(est);
                    return (
                      <button
                        key={est}
                        type="button"
                        onClick={() =>
                          setEstimulosExtras((prev) =>
                            ativo ? prev.filter((e) => e !== est) : [...prev, est]
                          )
                        }
                        className={`text-xs px-3 py-1.5 rounded-full border transition-all ${
                          ativo
                            ? "bg-primary text-primary-foreground border-primary shadow-[0_0_10px_rgba(220,38,38,0.4)]"
                            : "bg-secondary/40 border-border hover:border-primary/40"
                        }`}
                      >
                        {ativo ? "✓ " : "+ "}{est}
                      </button>
                    );
                  })}
                </div>
                {estimulosExtras.length > 0 && (
                  <p className="text-[11px] text-primary">
                    Incluindo: <strong>{estimulosExtras.join(", ")}</strong>
                  </p>
                )}
              </div>

              {/* === MODO AVANÇADO — botão abaixo dos Estímulos Extras === */}
              <button
                type="button"
                onClick={() => {
                  const next = !modoAvancado;
                  setModoAvancado(next);
                  if (next && diasAvancado.length === 0) {
                    const base = divisaoCustom.length > 0
                      ? divisaoCustom
                      : sugerirDivisoes(perfil.frequencia_semanal || 4, perfil.sexo, nivel);
                    setDiasAvancado(base.map((d) => ({ label: d, qtd: 5 })));
                  }
                }}
                className="w-full flex items-center justify-center gap-2 rounded-xl bg-primary px-4 py-3 text-white font-sans font-bold text-sm uppercase tracking-wide shadow-[0_0_25px_-5px_hsl(var(--primary)/0.7)] hover:brightness-110 active:scale-[0.99] transition-all"
                style={{ fontFamily: "'Inter', system-ui, sans-serif" }}
              >
                <Sparkles className="h-5 w-5" />
                {modoAvancado ? "Fechar edição livre" : "Editar divisão livremente"}
              </button>
              {!modoAvancado && (
                <p className="mt-2 text-xs text-muted-foreground leading-relaxed" style={{ fontFamily: "'Inter', system-ui, sans-serif" }}>
                  Use este modo para montar a divisão de treino manualmente: defina os dias da semana (ex.: A, B, C) e quantos exercícios cada dia terá. A IA respeitará sua montagem ao gerar o treino.
                </p>
              )}

              {modoAvancado && (
                <div className="space-y-3 rounded-xl border border-primary/30 bg-primary/5 p-3">
                  <p className="text-sm text-foreground/80" style={{ fontFamily: "'Inter', system-ui, sans-serif" }}>
                    Reordene, adicione ou remova dias e defina quantos exercícios por dia. A IA vai gerar respeitando sua montagem.
                  </p>
                  {diasAvancado.map((d, i) => (
                    <div key={i} className="flex flex-col sm:flex-row gap-2 items-stretch sm:items-center bg-background/40 border border-border/50 rounded-lg p-2">
                      <span className="text-xs font-bold text-primary w-6 shrink-0 text-center">
                        {String.fromCharCode(65 + i)}
                      </span>
                      <Input
                        value={d.label}
                        onChange={(e) => {
                          const novo = [...diasAvancado];
                          novo[i] = { ...novo[i], label: e.target.value };
                          setDiasAvancado(novo);
                        }}
                        placeholder="Ex: A — Glúteo/Posterior/Quadríceps"
                        className="text-sm flex-1"
                      />
                      <div className="flex items-center gap-1 shrink-0">
                        <Label className="text-[10px] uppercase text-muted-foreground">Qtd</Label>
                        <Input
                          type="number"
                          min={1}
                          max={12}
                          value={d.qtd}
                          onChange={(e) => {
                            const novo = [...diasAvancado];
                            novo[i] = { ...novo[i], qtd: Math.max(1, Math.min(12, Number(e.target.value) || 1)) };
                            setDiasAvancado(novo);
                          }}
                          className="w-16 text-sm text-center"
                        />
                        <Button
                          type="button"
                          variant="ghost"
                          size="icon"
                          className="h-8 w-8"
                          disabled={i === 0}
                          onClick={() => {
                            const novo = [...diasAvancado];
                            [novo[i - 1], novo[i]] = [novo[i], novo[i - 1]];
                            setDiasAvancado(novo);
                          }}
                        >
                          <ArrowUp className="h-3.5 w-3.5" />
                        </Button>
                        <Button
                          type="button"
                          variant="ghost"
                          size="icon"
                          className="h-8 w-8"
                          disabled={i === diasAvancado.length - 1}
                          onClick={() => {
                            const novo = [...diasAvancado];
                            [novo[i + 1], novo[i]] = [novo[i], novo[i + 1]];
                            setDiasAvancado(novo);
                          }}
                        >
                          <ArrowDown className="h-3.5 w-3.5" />
                        </Button>
                        <Button
                          type="button"
                          variant="ghost"
                          size="icon"
                          className="h-8 w-8 text-destructive hover:text-destructive"
                          onClick={() => setDiasAvancado(diasAvancado.filter((_, idx) => idx !== i))}
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </Button>
                      </div>
                    </div>
                  ))}

                  <div className="flex flex-col sm:flex-row gap-2 pt-1">
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      onClick={() => {
                        const proximaLetra = String.fromCharCode(65 + diasAvancado.length);
                        setDiasAvancado([...diasAvancado, { label: `${proximaLetra} — `, qtd: 5 }]);
                      }}
                      className="flex-1"
                    >
                      <Plus className="h-4 w-4 mr-1" /> Adicionar dia
                    </Button>
                    <Button
                      type="button"
                      size="sm"
                      disabled={generating || perfilLoading || diasAvancado.length === 0}
                      onClick={() => {
                        const labels = diasAvancado.map((d) => d.label.trim()).filter(Boolean);
                        if (labels.length === 0) { toast.error("Adicione pelo menos um dia."); return; }
                        const prompt = "MODO AVANÇADO — quantidade de exercícios EXATA por dia:\n" +
                          diasAvancado.map((d) => `• ${d.label.trim()} → ${d.qtd} exercícios`).join("\n") +
                          "\nRespeite EXATAMENTE a ordem, os músculos e a quantidade de exercícios por dia.";
                        setDivisaoCustom(labels);
                        setDivisaoSelecionadaId("custom-avancado");
                        void gerarComIA(labels, prompt);
                      }}
                      className="flex-1 bg-primary hover:bg-primary/90"
                    >
                      {generating ? <Loader2 className="h-4 w-4 animate-spin mr-2" /> : <Sparkles className="h-4 w-4 mr-2" />}
                      Gerar com IA (Avançado)
                    </Button>
                  </div>
                </div>
              )}
            </div>

            <div className="bg-black/40 border border-white/10 rounded-2xl p-3 sm:p-5 shadow-2xl backdrop-blur-sm">
              <div className="text-xs text-muted-foreground mb-3">
                {perfilLoading ? "Carregando dados reais do aluno..." : <>Divisão final: <strong className="text-foreground">{divisoes.join(" · ")}</strong></>}
              </div>
              <div className="flex flex-wrap gap-3">
                <Button onClick={() => salvarPerfil()} variant="outline">Salvar perfil</Button>
                <Button onClick={() => prepararGeracaoDaDivisao()} disabled={generating || perfilLoading} variant="outline">
                  {generating ? <Loader2 className="h-4 w-4 animate-spin mr-2" /> : <Sparkles className="h-4 w-4 mr-2" />}
                  {perfilLoading ? "Aguardando perfil" : "Gerar e revisar"}
                </Button>
                <ImportPlanoIA
                  tipo="treino"
                  tenantId={tenant?.id}
                  alunoId={alunoId}
                  disabled={generating || perfilLoading}
                  onExtracted={(data) => {
                    const dias = Array.isArray(data?.dias) ? data.dias : [];
                    if (dias.length === 0) {
                      toast.error("Nenhum treino encontrado no arquivo.");
                      return;
                    }
                    const novos: ExercicioPrescrito[] = [];
                    const labels: string[] = [];
                    dias.forEach((d: any) => {
                      const label = (d?.dia || "").toString().trim() || `Dia ${labels.length + 1}`;
                      if (!labels.includes(label)) labels.push(label);
                      const exs = Array.isArray(d?.exercicios) ? d.exercicios : [];
                      exs.forEach((ex: any, idx: number) => {
                        novos.push({
                          dia_semana: label,
                          ordem: idx,
                          exercicio: ex?.nome || "",
                          series: (ex?.series ?? "3").toString(),
                          repeticoes: (ex?.repeticoes ?? "10-12").toString(),
                          cadencia: ex?.cadencia || "",
                          detalhes_execucao: ex?.detalhes_execucao || "",
                          observacao: ex?.observacao || "",
                        });
                      });
                    });
                    setDivisaoCustom(labels);
                    setDivisaoSelecionadaId("custom-editar");
                    setExercicios(novos);
                    setPendingReview(true);
                    if (data?.cardio) setCardio(String(data.cardio));
                  }}
                />
              </div>
            </div>

            {/* Cardio */}
            {cardio && (
              <div className="bg-accent/10 border border-accent/30 rounded-2xl p-4">
                <p className="text-xs uppercase tracking-wider text-accent font-bold mb-1">Cardio sugerido</p>
                <p className="text-sm">{cardio}</p>
              </div>
            )}

            {/* Alerta de restrição clínica (trava de segurança) */}
            {restricoesIA && (
              <div className="bg-destructive/10 border border-destructive/50 rounded-2xl p-4 sm:p-5 animate-in fade-in slide-in-from-top-2">
                <p className="text-[10px] uppercase tracking-[0.25em] text-destructive font-bold mb-1">
                  ⚠️ Restrição clínica detectada · gravidade {restricoesIA.gravidade}
                </p>
                <h3 className="font-display text-base sm:text-lg leading-tight">
                  {restricoesIA.regioes.length > 0 ? restricoesIA.regioes.join(" · ") : "Restrição relatada na anamnese"}
                </h3>
                <p className="text-xs text-muted-foreground mt-2">
                  Relato do aluno: <span className="text-foreground">{restricoesIA.relato}</span>
                </p>
                {restricoesIA.bloqueados.length > 0 && (
                  <div className="mt-3 space-y-1">
                    <p className="text-xs font-bold">
                      {restricoesIA.bloqueados.length} exercício(s) contraindicado(s) foram substituídos automaticamente:
                    </p>
                    {restricoesIA.bloqueados.map((b, i) => (
                      <p key={i} className="text-[11px] text-muted-foreground">
                        • <span className="line-through">{b.nome}</span> → <strong className="text-foreground">{b.substituto}</strong> ({b.motivo})
                      </p>
                    ))}
                  </div>
                )}
                <p className="text-[11px] text-muted-foreground mt-3 leading-relaxed">
                  Treino para aluno com patologia diagnosticada exige <strong className="text-foreground">liberação médica ou fisioterapêutica</strong>. Revise exercício por exercício antes de enviar.
                </p>
              </div>
            )}

            {/* Banner de revisão pós IA */}
            {pendingReview && exercicios.length > 0 && (
              <div className="bg-primary/10 border border-primary/40 rounded-2xl p-4 sm:p-5 shadow-[0_0_25px_-8px_hsl(var(--primary)/0.6)] animate-in fade-in slide-in-from-top-2">
                <p className="text-[10px] uppercase tracking-[0.25em] text-primary font-bold mb-1">Revisão necessária</p>
                <h3 className="font-display text-base sm:text-lg leading-tight">A IA gerou {exercicios.length} exercícios. Confira tudo antes de enviar ao aluno.</h3>
                <p className="text-xs text-muted-foreground mt-2">Edite o que precisar abaixo. O treino só vai para o aluno quando você clicar em <strong className="text-foreground">Confirmar e enviar</strong> no cabeçalho da prescrição.</p>
                <Button onClick={() => prepararGeracaoDaDivisao()} disabled={generating} variant="outline" className="mt-3">
                  {generating ? <Loader2 className="h-4 w-4 animate-spin mr-2" /> : <Sparkles className="h-4 w-4 mr-2" />}
                  Refazer com IA
                </Button>
              </div>
            )}

            {/* Editor de prescrição */}
            <div className="bg-black/40 border border-white/10 rounded-2xl p-3 sm:p-5 shadow-2xl backdrop-blur-sm space-y-4 sm:space-y-5">
              <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2">
                <h2 className="font-display text-lg sm:text-xl">PRESCRIÇÃO</h2>
                <div className="flex flex-col sm:flex-row gap-2 w-full sm:w-auto">
                  <Button
                    onClick={baixarPlanilhaPdf}
                    disabled={exercicios.length === 0}
                    size="sm"
                    variant="outline"
                    className="w-full sm:w-auto"
                  >
                    <FileDown className="h-4 w-4 mr-2" />
                    PDF Clássico
                  </Button>
                  <Button
                    onClick={baixarPlanilhaPdfDark}
                    disabled={exercicios.length === 0}
                    size="sm"
                    className="w-full sm:w-auto bg-black hover:bg-black/80 text-white border border-primary/60"
                  >
                    <FileDown className="h-4 w-4 mr-2" />
                    PDF Premium
                  </Button>
                  <Button onClick={() => salvarPrescricao()} disabled={saving} size="sm" className="w-full sm:w-auto">
                    {saving ? <Loader2 className="h-4 w-4 animate-spin mr-2" /> : <Save className="h-4 w-4 mr-2" />}
                    {isAvulso ? "Salvar treino avulso" : pendingReview ? "Confirmar e enviar" : "Salvar prescrição"}
                  </Button>
                </div>
              </div>

              {dias.length === 0 && (
                <p className="text-sm text-muted-foreground">Sem exercícios. Gere com IA ou adicione manualmente.</p>
              )}

              {dias.map((dia, diaIdx) => (
                <>
                  {diaIdx > 0 && (
                    <div className="flex justify-center my-5 sm:my-6" aria-hidden>
                      <div className="h-1.5 w-full rounded-full bg-white/80 shadow-[0_0_8px_rgba(255,255,255,0.4)]" />
                    </div>
                  )}
                <div
                  key={dia}
                  className="relative overflow-hidden rounded-xl bg-gradient-to-b from-zinc-900 via-zinc-950 to-black border border-white/10"
                >
                  {/* Capa estilo pôster Netflix */}
                  <div className="relative overflow-hidden">
                    <div className="absolute inset-0 bg-gradient-to-br from-zinc-800/70 via-zinc-950 to-black" />
                    <div className="absolute inset-0 bg-gradient-to-t from-black via-black/55 to-transparent" />
                    {/* Faixa de banner superior */}
                    <div className="absolute top-0 left-0 right-0 h-[3px] bg-gradient-to-r from-transparent via-primary to-transparent opacity-90" />
                    <div className="relative flex items-center justify-between gap-2 px-4 pt-5 pb-3">
                      <div className="flex items-center gap-2.5 min-w-0 flex-1">
                        <select
                          value={diaIdx + 1}
                          title="Ordem do dia na semana — escolha para mover"
                          onChange={(ev) => moveDiaPara(dia, parseInt(ev.target.value, 10))}
                          className="h-7 w-11 shrink-0 cursor-pointer rounded-md bg-primary text-center font-display text-sm font-bold text-primary-foreground"
                        >
                          {dias.map((_, i) => (
                            <option key={i} value={i + 1}>
                              {i + 1}
                            </option>
                          ))}
                        </select>
                        <span className="font-display text-[10px] tracking-[0.3em] text-primary/90 uppercase shrink-0 select-none">Treino</span>
                        <Input
                          defaultValue={dia}
                          onBlur={(ev) => renameDia(dia, ev.target.value)}
                          onKeyDown={(ev) => { if (ev.key === "Enter") (ev.target as HTMLInputElement).blur(); }}
                          className="flex-1 min-w-0 font-bold text-sm sm:text-base tracking-normal text-white bg-transparent border-dashed border-white/20 focus:border-primary/60 placeholder:text-white/40"
                          title="Edite o nome do treino do dia (ex: Peito e Tríceps)"
                        />
                      </div>
                      <Button size="sm" variant="ghost" onClick={() => addEx(dia)} className="shrink-0 h-8 px-2 text-xs text-white/80 hover:text-primary hover:bg-primary/10">
                        <Plus className="h-3.5 w-3.5 mr-1" /> Adicionar
                      </Button>
                    </div>
                  </div>
                  {/* Conteúdo: exercícios do dia */}
                  <div className="relative p-3 sm:p-4 space-y-3 border-t border-white/5 bg-black/40">
                  {exercicios
                    .map((e, globalIdx) => ({ e, globalIdx }))
                    .filter(({ e }) => e.dia_semana === dia)
                    .map(({ e, globalIdx }, localIdx, arr) => {
                      const sugestoes = suggestionsForDia(dia);
                      const match = biblioteca.find((b) => normalizarTexto(b.nome) === normalizarTexto(e.exercicio || ""));
                      const temVideo = !!(match?.video_coach_url || match?.video_url);
                      return (
                      <div key={globalIdx} className="bg-secondary/30 border border-border/60 rounded-lg p-3 space-y-2.5 relative">
                        <div className="flex items-center justify-between gap-2">
                          <div className="flex items-center gap-1.5">
                            <span className="text-[10px] uppercase tracking-wider text-primary font-bold">Exercício {localIdx + 1}</span>
                            {temVideo && (
                              <ExerciseVideoButton
                                videoCoachUrl={match?.video_coach_url}
                                videoUrl={match?.video_url}
                                exerciseName={e.exercicio || `Exercício ${localIdx + 1}`}
                              />
                            )}
                          </div>
                          <div className="flex items-center gap-0.5">
                            <select
                              value={localIdx + 1}
                              title="Posição — escolha para mover"
                              className="h-7 w-11 rounded-md border border-border/60 bg-background/60 text-center text-xs"
                              onChange={(ev) => {
                                const v = parseInt(ev.target.value, 10);
                                if (!Number.isNaN(v) && v !== localIdx + 1) moveExToPos(globalIdx, v);
                              }}
                            >
                              {arr.map((_, i) => (
                                <option key={i} value={i + 1}>
                                  {i + 1}
                                </option>
                              ))}
                            </select>


                            <Button size="icon" variant="ghost" className="h-7 w-7" disabled={localIdx === 0} onClick={() => moveEx(globalIdx, -1)} title="Mover para cima">
                              <ArrowUp className="h-3.5 w-3.5" />
                            </Button>
                            <Button size="icon" variant="ghost" className="h-7 w-7" disabled={localIdx === arr.length - 1} onClick={() => moveEx(globalIdx, 1)} title="Mover para baixo">
                              <ArrowDown className="h-3.5 w-3.5" />
                            </Button>
                            <Button size="icon" variant="ghost" className="h-7 w-7" onClick={() => removeEx(globalIdx)}>
                              <Trash2 className="h-3.5 w-3.5 text-destructive" />
                            </Button>
                          </div>
                        </div>
                        <div>
                          <Label className="text-[10px] uppercase tracking-wider text-muted-foreground">Nome do exercício</Label>
                          <ExercisePicker
                            value={e.exercicio}
                            sugestoes={sugestoes}
                            biblioteca={biblioteca}
                            onChangeText={(v) => updateEx(globalIdx, { exercicio: v })}
                            onPick={(b) => updateEx(globalIdx, { exercicio: b.nome, detalhes_execucao: b.descricao || "" })}
                          />
                        </div>
                        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                          <div>
                            <Label className="text-[10px] uppercase tracking-wider text-muted-foreground">Séries</Label>
                            <Input placeholder="4" value={e.series} onChange={(ev) => updateEx(globalIdx, { series: ev.target.value })} className="mt-1" />
                          </div>
                          <div>
                            <Label className="text-[10px] uppercase tracking-wider text-muted-foreground">Reps</Label>
                            <Input placeholder="8-12" value={e.repeticoes} onChange={(ev) => updateEx(globalIdx, { repeticoes: ev.target.value })} className="mt-1" />
                          </div>
                          <div>
                            <Label className="text-[10px] uppercase tracking-wider text-muted-foreground">Cadência</Label>
                            <Input placeholder="3-1-X-0" value={e.cadencia} onChange={(ev) => updateEx(globalIdx, { cadencia: ev.target.value })} className="mt-1" />
                          </div>
                          <div>
                            <Label htmlFor={`descanso-${globalIdx}`} className="text-[10px] uppercase tracking-wider text-muted-foreground">Descanso (segundos)</Label>
                            <Input
                              id={`descanso-${globalIdx}`}
                              type="number"
                              inputMode="numeric"
                              min={0}
                              step={1}
                              value={e.tempo_descanso_segundos ?? 90}
                              onChange={(ev) => updateEx(globalIdx, {
                                tempo_descanso_segundos: ev.target.value === "" ? null : Number(ev.target.value),
                              })}
                              className="mt-1"
                            />
                          </div>
                        </div>
                        <div>
                          <Label className="text-[10px] uppercase tracking-wider text-muted-foreground">Detalhes de execução</Label>
                          <Textarea className="min-h-[60px] text-xs mt-1" placeholder="Ex: warm-up sets, RPE, técnica..." value={e.detalhes_execucao} onChange={(ev) => updateEx(globalIdx, { detalhes_execucao: ev.target.value })} />
                        </div>
                        <div>
                          <Label className="text-[10px] uppercase tracking-wider text-muted-foreground">Observação</Label>
                          <Textarea className="min-h-[50px] text-xs mt-1" placeholder="Observações para o aluno..." value={e.observacao} onChange={(ev) => updateEx(globalIdx, { observacao: ev.target.value })} />
                        </div>
                        <div>
                          <Label className="text-[10px] uppercase tracking-wider text-muted-foreground">Técnica avançada</Label>
                          <TecnicaAvancadaPicker
                            value={e.tecnica_avancada || ""}
                            tenantId={tenant?.id}
                            tecnicas={tecnicas}
                            onChange={(v) => updateEx(globalIdx, { tecnica_avancada: v })}
                            onReload={reloadTecnicas}
                          />
                        </div>
                      </div>
                      );
                    })}
                  </div>
                </div>
                </>
              ))}

              {dias.length === 0 && (
                <Button onClick={() => addEx(divisoes[0] || "Treino A")} variant="outline">
                  <Plus className="h-4 w-4 mr-1" /> Começar do zero
                </Button>
              )}
            </div>
          </>
        )}
      </main>
    </div>
  );
};

type BibItem = { id: string; nome: string; grupo_muscular: string; video_url: string | null; video_coach_url: string | null; descricao?: string | null };

const ExercisePicker = ({
  value,
  sugestoes,
  biblioteca,
  onChangeText,
  onPick,
}: {
  value: string;
  sugestoes: BibItem[];
  biblioteca: BibItem[];
  onChangeText: (v: string) => void;
  onPick: (b: BibItem) => void;
}) => {
  const [open, setOpen] = useState(false);
  const [busca, setBusca] = useState("");

  const q = normalizarTexto(busca.trim());
  const filtrar = (list: BibItem[]) =>
    q ? list.filter((b) => normalizarTexto(`${b.nome} ${b.grupo_muscular}`).includes(q)) : list;
  const listaSug = filtrar(sugestoes);
  // Sempre lista a biblioteca completa (todos os grupos), inclusive itens sem grupo salvo
  const listaOutros = filtrar(biblioteca);

  const Item = ({ b }: { b: BibItem }) => (
    <li>
      <button
        type="button"
        onClick={() => {
          onPick(b);
          setOpen(false);
          setBusca("");
        }}
        className="w-full text-left px-3 py-2 hover:bg-primary/10 flex items-center justify-between gap-2"
      >
        <span className="text-xs truncate flex items-center gap-1.5">
          {(b.video_coach_url || b.video_url) && <Video className="h-3 w-3 text-emerald-400 shrink-0" />}
          {b.nome}
        </span>
        <span className="text-[9px] uppercase text-muted-foreground shrink-0">{b.grupo_muscular}</span>
      </button>
    </li>
  );

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <div className="relative isolate mt-1 overflow-visible">
        <Input
          placeholder="Ex: Supino Reto"
          value={value}
          onChange={(ev) => onChangeText(ev.target.value)}
          className="relative z-0 w-full min-w-0 pr-14"
        />
        <PopoverTrigger asChild>
          <Button
            type="button"
            size="icon"
            className="absolute right-px top-px z-[60] h-[calc(100%-2px)] w-12 shrink-0 overflow-visible rounded-l-none rounded-r-[5px] border-0 border-l border-primary-foreground/30 bg-primary p-0 text-primary-foreground opacity-100 shadow-none hover:bg-primary focus-visible:z-[70] [&_svg]:relative [&_svg]:z-[70] [&_svg]:!h-6 [&_svg]:!w-6"
            title="Buscar exercícios salvos nos vídeos técnicos"
            aria-label="Buscar exercícios salvos nos vídeos técnicos"
          >
            <ChevronDown className="h-5 w-5" />
          </Button>
        </PopoverTrigger>
      </div>
      <PopoverContent align="end" className="w-[300px] p-0 max-h-[22rem] overflow-auto">
        <div className="p-2 border-b border-border/40 sticky top-0 bg-popover z-10">
          <Input
            autoFocus
            value={busca}
            onChange={(ev) => setBusca(ev.target.value)}
            placeholder="Buscar exercício..."
            className="h-8 text-xs"
          />
        </div>
        {listaSug.length === 0 && listaOutros.length === 0 ? (
          <div className="p-3 text-xs text-muted-foreground">Nenhum exercício encontrado. Cadastre na Biblioteca.</div>
        ) : (
          <>
            {listaSug.length > 0 && (
              <>
                <div className="px-3 py-1.5 text-[10px] uppercase tracking-wider text-muted-foreground bg-secondary/40">
                  Sugestões do dia · {listaSug.length}
                </div>
                <ul className="divide-y divide-border/30">
                  {listaSug.map((b) => (
                    <Item key={b.id} b={b} />
                  ))}
                </ul>
              </>
            )}
            {listaOutros.length > 0 && (
              <>
                <div className="px-3 py-1.5 text-[10px] uppercase tracking-wider text-muted-foreground bg-secondary/40">
                  Todos os exercícios · {listaOutros.length}
                </div>
                <ul className="divide-y divide-border/30">
                  {listaOutros.map((b) => (
                    <Item key={b.id} b={b} />
                  ))}
                </ul>
              </>
            )}
          </>
        )}
      </PopoverContent>
    </Popover>
  );
};

export default AdminMontarTreino;
