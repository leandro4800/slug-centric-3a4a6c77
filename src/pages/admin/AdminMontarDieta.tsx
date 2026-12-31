import { useEffect, useMemo, useState, useCallback, useRef } from "react";
import { useNavigate, useParams, useSearchParams } from "react-router-dom";
import { supabase } from "@/integrations/supabase/client";
import { useBranding } from "@/contexts/BrandingProvider";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Loader2, Sparkles, Save, Apple, Trash2, Plus, Mic, MicOff, Send, Calculator, FileDown } from "lucide-react";
import { AdminBackButton } from "@/components/admin/AdminBackButton";
import { ImportPlanoIA } from "@/components/admin/ImportPlanoIA";
import { toast } from "sonner";
import { toNivelCanonico, toNivelEdgeKey } from "@/lib/nivel-experiencia";
import jsPDF from "jspdf";
import autoTable from "jspdf-autotable";
import { loadImageDataUrl, renderPdfHeader, getTenantPrimaryRgb } from "@/lib/pdf-branding";
import imgBreakfast from "@/assets/meal-breakfast.jpg";
import imgLunch from "@/assets/meal-lunch.jpg";
import imgSnack from "@/assets/meal-snack.jpg";
import imgDinner from "@/assets/meal-dinner.jpg";
import imgPre from "@/assets/meal-pre.jpg";
import imgPost from "@/assets/meal-post.jpg";
import imgSupper from "@/assets/meal-supper.jpg";
import platformLogo from "@/assets/alphacoach-logo.jpeg";
import { TRAINING_GOALS } from "@/lib/training-goals";

const mealImgFor = (nome: string): string => {
  const n = (nome || "").toLowerCase();
  if (n.includes("pós") || n.includes("pos-treino") || n.includes("pos treino")) return imgPost;
  if (n.includes("pré") || n.includes("pre-treino") || n.includes("pre treino")) return imgPre;
  if (n.includes("ceia") || n.includes("noite")) return imgSupper;
  if (n.includes("jantar")) return imgDinner;
  if (n.includes("almoço") || n.includes("almoco")) return imgLunch;
  if (n.includes("café") || n.includes("cafe") || n.includes("manhã") || n.includes("manha")) return imgBreakfast;
  if (n.includes("lanche")) return imgSnack;
  return imgBreakfast;
};

const mealWeightFor = (nome: string): number => {
  const n = (nome || "").toLowerCase();
  if (n.includes("almoço") || n.includes("almoco")) return 30;
  if (n.includes("jantar")) return 25;
  if (n.includes("café") || n.includes("cafe") || n.includes("manhã") || n.includes("manha")) return 20;
  if (n.includes("pré") || n.includes("pre")) return 12;
  if (n.includes("pós") || n.includes("pos")) return 15;
  if (n.includes("lanche")) return 10;
  if (n.includes("ceia") || n.includes("noite")) return 8;
  return 15;
};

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
  pescoco_cm: number | null;
  cintura_cm: number | null;
  quadril_cm: number | null;
  objetivo: string | null;
  tempo_treino: string | null;
}

const AdminMontarDieta = () => {
  const { slug } = useParams();
  const [searchParams] = useSearchParams();
  const navigate = useNavigate();
  const { tenant } = useBranding();
  const [alunos, setAlunos] = useState<Aluno[]>([]);
  const [alunoId, setAlunoId] = useState<string>(searchParams.get("aluno") || "");
  const [isAvulso, setIsAvulso] = useState(searchParams.get("avulso") === "1");
  const [refeicoesDia, setRefeicoesDia] = useState<number>(4);
  const [perfil, setPerfil] = useState<PerfilTreino>({
    sexo: "", idade: null, peso_kg: null, altura_cm: null, bf_pct: null,
    pescoco_cm: null, cintura_cm: null, quadril_cm: null,
    objetivo: "hipertrofia", tempo_treino: "Intermediário",
  });
  const [generating, setGenerating] = useState(false);
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [refeicoes, setRefeicoes] = useState<Array<{ id?: string, nome: string, horario: string, descricao_ia: string }>>([]);
  const [dietaId, setDietaId] = useState<string | null>(null);
  const [isPublished, setIsPublished] = useState(false);
  const [isRecording, setIsRecording] = useState(false);
  const [adjusting, setAdjusting] = useState(false);
  const [recalculating, setRecalculating] = useState(false);
  const [macrosCalculados, setMacrosCalculados] = useState<{ kcal: number; proteina_g: number; carboidrato_g: number; lipideos_g: number } | null>(null);
  const [macroDetails, setMacroDetails] = useState<Array<{ nome: string; kcal: number; proteina_g: number; carboidrato_g: number; lipideos_g: number }> | null>(null);
  const [iaCommand, setIaCommand] = useState(searchParams.get("prompt") || "");
  const recognitionRef = useRef<any>(null);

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
      const avulsos = ((avulsoData as any[]) || []).map((a) => ({
        id: a.id,
        nome_completo: `${a.nome} (avulso)`,
        email: a.email,
        avulso: true,
      }));
      setAlunos([...((data as Aluno[]) || []), ...avulsos]);
    })();
  }, [tenant]);

  useEffect(() => {
    setIsAvulso(searchParams.get("avulso") === "1");
    setAlunoId(searchParams.get("aluno") || "");
  }, [searchParams]);

  useEffect(() => {
    if (!alunoId) return;
    void (async () => {
      setLoading(true);
      const avulsoRes = isAvulso
        ? await (supabase as any)
          .from("avaliacao_avulsa_alunos")
          .select("nome, sexo, data_nascimento, peso_inicial_kg, altura_cm, dieta_json")
          .eq("id", alunoId)
          .eq("tenant_id", tenant?.id)
          .maybeSingle()
        : { data: null };
      const avulso = avulsoRes.data as any;
      const [perfilTreinoRes, perfilRes, avaliacaoRes, anamneseRes] = isAvulso ? [
        { data: null },
        { data: avulso ? { sexo: avulso.sexo, data_nascimento: avulso.data_nascimento } : null },
        await supabase.from("avaliacoes_fisicas").select("peso_kg, altura_cm, bf_pct_calculado, pescoco_cm, cintura_cm, quadril_cm, idade, sexo").eq("aluno_id", alunoId).order("data", { ascending: false }).limit(1).maybeSingle(),
        { data: null },
      ] : await Promise.all([
        supabase.from("perfis_treino").select("*").eq("aluno_id", alunoId).maybeSingle(),
        supabase.from("perfis").select("sexo, data_nascimento").eq("id", alunoId).maybeSingle(),
        supabase.from("avaliacoes_fisicas").select("peso_kg, altura_cm, bf_pct_calculado, pescoco_cm, cintura_cm, quadril_cm, idade, sexo").eq("aluno_id", alunoId).order("data", { ascending: false }).limit(1).maybeSingle(),
        supabase.from("anamnese_aluno").select("nivel_experiencia, refeicoes_dia").eq("aluno_id", alunoId).maybeSingle(),
      ]);

      const pt = perfilTreinoRes.data as any;
      const pr = perfilRes.data as any;
      const av = avaliacaoRes.data as any;
      const an = anamneseRes.data as any;

      let idadeCalc: number | null = null;
      if (pr?.data_nascimento) {
        const nasc = new Date(pr.data_nascimento);
        idadeCalc = Math.floor((Date.now() - nasc.getTime()) / (365.25 * 24 * 60 * 60 * 1000));
      }

      setPerfil({
        sexo: pt?.sexo || pr?.sexo || av?.sexo || "",
        idade: pt?.idade ?? av?.idade ?? idadeCalc,
        peso_kg: pt?.peso_kg ?? av?.peso_kg ?? avulso?.peso_inicial_kg ?? null,
        altura_cm: pt?.altura_cm ?? av?.altura_cm ?? avulso?.altura_cm ?? null,
        bf_pct: pt?.bf_pct ?? av?.bf_pct_calculado ?? null,
        pescoco_cm: pt?.pescoco_cm ?? av?.pescoco_cm ?? null,
        cintura_cm: pt?.cintura_cm ?? av?.cintura_cm ?? null,
        quadril_cm: pt?.quadril_cm ?? av?.quadril_cm ?? null,
        objetivo: pt?.objetivo || "hipertrofia",
        tempo_treino: toNivelCanonico(pt?.tempo_treino || an?.nivel_experiencia) || "Intermediário",
      });
      setRefeicoesDia(an?.refeicoes_dia || 4);
      setLoading(false);

      if (isAvulso) {
        const dj: any = avulso?.dieta_json || null;
        if (dj && Array.isArray(dj.refeicoes)) {
          setRefeicoes(dj.refeicoes as any[]);
          const ma: any = dj.macros_alvo || {};
          setMacrosCalculados({
            kcal: Math.round(dj.kcal_alvo || 0),
            proteina_g: Math.round(ma.proteina_g || 0),
            carboidrato_g: Math.round(ma.carboidrato_g || 0),
            lipideos_g: Math.round(ma.lipideos_g || 0),
          });
          setMacroDetails(Array.isArray(dj.macro_details) ? dj.macro_details : null);
        } else {
          setRefeicoes([]);
          setMacrosCalculados(null);
          setMacroDetails(null);
        }
        setDietaId(null);
        setIsPublished(false);
        return;
      }

      const { data: d } = await supabase
        .from("dietas")
        .select("id, is_published, kcal_alvo, macros_alvo")
        .eq("user_id", alunoId)
        .order("created_at", { ascending: false })
        .limit(1)
        .maybeSingle();
      
      if (d) {
        setDietaId(d.id);
        setIsPublished(!!d.is_published);
        const ma: any = (d as any).macros_alvo || {};
        if ((d as any).kcal_alvo || ma.proteina_g || ma.carboidrato_g || ma.lipideos_g) {
          setMacrosCalculados({
            kcal: Math.round((d as any).kcal_alvo || 0),
            proteina_g: Math.round(ma.proteina_g || 0),
            carboidrato_g: Math.round(ma.carboidrato_g || 0),
            lipideos_g: Math.round(ma.lipideos_g || 0),
          });
        } else {
          setMacrosCalculados(null);
          setMacroDetails(null);
        }
        const { data: refs } = await supabase
          .from("refeicoes")
          .select("*")
          .eq("dieta_id", d.id)
          .order("ordem");
        if (refs) setRefeicoes(refs as any[]);
      } else {
        setDietaId(null);
        setIsPublished(false);
        setRefeicoes([]);
        setMacrosCalculados(null);
        setMacroDetails(null);
      }
    })();
  }, [alunoId, isAvulso, tenant?.id]);

  const salvarPerfil = async (silent = false) => {
    if (!alunoId || !tenant) return;
    if (isAvulso) {
      if (!silent) toast.info("Avaliação avulsa não altera perfil do app. Revise e baixe o PDF.");
      return;
    }
    const { error } = await supabase
      .from("perfis_treino")
      .upsert({ 
        aluno_id: alunoId, 
        tenant_id: tenant.id, 
        sexo: perfil.sexo,
        idade: perfil.idade,
        peso_kg: perfil.peso_kg,
        altura_cm: perfil.altura_cm,
        bf_pct: perfil.bf_pct,
        pescoco_cm: perfil.pescoco_cm,
        cintura_cm: perfil.cintura_cm,
        quadril_cm: perfil.quadril_cm,
        objetivo: perfil.objetivo,
        tempo_treino: perfil.tempo_treino
      } as any, { onConflict: "aluno_id" });
    
    if (error) {
      if (!silent) toast.error("Erro ao salvar perfil: " + error.message);
    } else if (!silent) {
      toast.success("Perfil atualizado!");
    }
  };

  const gerarComIA = useCallback(async (customPrompt?: string, skipConfirm = false) => {
    if (!alunoId) {
      toast.error("Selecione um aluno.");
      return;
    }
    if (!perfil.peso_kg || !perfil.altura_cm) {
      toast.error("Peso e altura são obrigatórios.");
      return;
    }

    if (!skipConfirm) {
      const resumo = `Confirmar geração da dieta?\n\nObjetivo: ${perfil.objetivo || "-"}\nPeso: ${perfil.peso_kg}kg • Altura: ${perfil.altura_cm}cm\nIdade: ${perfil.idade || "-"} • Sexo: ${perfil.sexo || "-"}\nRefeições/dia: ${refeicoesDia}\n\nA dieta será criada como RASCUNHO. Você poderá revisar e ajustar antes de enviar ao aluno.`;
      if (!window.confirm(resumo)) return;
    }

    setGenerating(true);
    const toastId = toast.loading("Gerando dieta...");
    
    try {
      if (!isAvulso) await salvarPerfil(true);
      const activePrompt = customPrompt || iaCommand || "";
      const sexoNorm = (perfil.sexo || "").toLowerCase();
      const sexoEnvio = sexoNorm.startsWith("f") ? "F" : "M";

      const { data, error } = await supabase.functions.invoke("gerar-dieta", {
        body: { 
          aluno_id: alunoId,
          avulso: isAvulso,
          objetivo: perfil.objetivo,
          peso_kg: perfil.peso_kg,
          altura_cm: perfil.altura_cm,
          idade: perfil.idade,
          sexo: sexoEnvio,
          nivel: toNivelEdgeKey(perfil.tempo_treino),
          bf_pct: perfil.bf_pct,
          pescoco_cm: perfil.pescoco_cm,
          cintura_cm: perfil.cintura_cm,
          quadril_cm: perfil.quadril_cm,
          prompt: activePrompt,
          refeicoes_dia: refeicoesDia
        },
      });
      if (error) throw error;
      toast.success(
        data?.em_revisao
          ? "Dieta gerada e enviada para revisão. O aluno só recebe depois de aprovada."
          : "Dieta gerada com sucesso!",
        { id: toastId, duration: data?.em_revisao ? 8000 : undefined },
      );
      
      if (isAvulso && data?.refeicoes) {
        setDietaId(null);
        setIsPublished(false);
        const refs = (data.refeicoes || []).map((r: any, i: number) => ({
          nome: r.nome || `Refeição ${i + 1}`,
          horario: r.horario || "08:00:00",
          descricao_ia: r.descricao_ia || "",
        }));
        setRefeicoes(refs);
        const ma: any = data.macros_alvo || {};
        const macros = {
          kcal: Math.round(data.kcal_alvo || 0),
          proteina_g: Math.round(ma.proteina_g || 0),
          carboidrato_g: Math.round(ma.carboidrato_g || 0),
          lipideos_g: Math.round(ma.lipideos_g || 0),
        };
        setMacrosCalculados(macros);
        // Persistir a dieta do aluno avulso para permitir re-download do PDF
        await (supabase as any)
          .from("avaliacao_avulsa_alunos")
          .update({ dieta_json: { refeicoes: refs, kcal_alvo: macros.kcal, macros_alvo: { proteina_g: macros.proteina_g, carboidrato_g: macros.carboidrato_g, lipideos_g: macros.lipideos_g }, objetivo: perfil.objetivo } })
          .eq("id", alunoId);
      } else if (data?.dieta_id) {
        setDietaId(data.dieta_id);
        setIsPublished(false); // Sempre gera como rascunho
        const [{ data: refs }, { data: dRow }] = await Promise.all([
          supabase.from("refeicoes").select("*").eq("dieta_id", data.dieta_id).order("ordem"),
          supabase.from("dietas").select("kcal_alvo, macros_alvo").eq("id", data.dieta_id).maybeSingle(),
        ]);
        if (refs) setRefeicoes(refs as any[]);
        const ma: any = (dRow as any)?.macros_alvo || {};
        if (dRow) {
          setMacrosCalculados({
            kcal: Math.round((dRow as any).kcal_alvo || 0),
            proteina_g: Math.round(ma.proteina_g || 0),
            carboidrato_g: Math.round(ma.carboidrato_g || 0),
            lipideos_g: Math.round(ma.lipideos_g || 0),
          });
        }
      }
    } catch (e: any) {
      toast.error(e.message || "Falha ao gerar.", { id: toastId });
    } finally {
      setGenerating(false);
    }
  }, [alunoId, perfil, tenant, searchParams, refeicoesDia, isAvulso, iaCommand]);

  const addRefeicao = () => {
    setRefeicoes(prev => [
      ...prev,
      { nome: `Refeição ${prev.length + 1}`, horario: "08:00:00", descricao_ia: "" }
    ]);
  };

  const removeRefeicao = (idx: number) => {
    setRefeicoes(prev => prev.filter((_, i) => i !== idx));
  };

  const updateRefeicao = (idx: number, patch: any) => {
    setRefeicoes(prev => prev.map((r, i) => i === idx ? { ...r, ...patch } : r));
  };

  const salvarPrescricaoDieta = async (publish = false) => {
    if (!alunoId || !tenant) return;
    if (isAvulso) {
      setSaving(true);
      const toastId = toast.loading("Salvando dieta do aluno avulso...");
      try {
        const payload = {
          refeicoes: refeicoes.map((r) => ({
            nome: r.nome,
            horario: r.horario,
            descricao_ia: r.descricao_ia,
          })),
          kcal_alvo: Math.round(macrosCalculados?.kcal || 0),
          macros_alvo: {
            proteina_g: Math.round(macrosCalculados?.proteina_g || 0),
            carboidrato_g: Math.round(macrosCalculados?.carboidrato_g || 0),
            lipideos_g: Math.round(macrosCalculados?.lipideos_g || 0),
          },
          objetivo: perfil.objetivo,
        };
        const { error } = await (supabase as any)
          .from("avaliacao_avulsa_alunos")
          .update({ dieta_json: payload })
          .eq("id", alunoId);
        if (error) throw error;
        toast.success("Dieta salva. Você pode gerar o PDF quando quiser.", { id: toastId });
      } catch (e: any) {
        toast.error("Erro ao salvar: " + e.message, { id: toastId });
      } finally {
        setSaving(false);
      }
      return;
    }
    setSaving(true);
    const toastId = toast.loading(publish ? "Publicando dieta..." : "Salvando rascunho...");

    try {
      let currentDietaId = dietaId;

      const dietData: any = {
        user_id: alunoId,
        objetivo: perfil.objetivo,
        is_published: publish || isPublished,
      };
      if (macrosCalculados) {
        dietData.kcal_alvo = Math.round(macrosCalculados.kcal || 0);
        dietData.macros_alvo = {
          proteina_g: Math.round(macrosCalculados.proteina_g || 0),
          carboidrato_g: Math.round(macrosCalculados.carboidrato_g || 0),
          lipideos_g: Math.round(macrosCalculados.lipideos_g || 0),
          badge: "Calculado pelos alimentos",
        };
      }

      if (!currentDietaId) {
        const { data: d, error: dErr } = await supabase
          .from("dietas")
          .insert({
            ...dietData,
            kcal_alvo: dietData.kcal_alvo ?? 0,
            macros_alvo: dietData.macros_alvo ?? {},
          })
          .select()
          .single();
        if (dErr) throw dErr;
        currentDietaId = d.id;
        setDietaId(d.id);
      } else {
        const { error: updErr } = await supabase
          .from("dietas")
          .update(dietData)
          .eq("id", currentDietaId);
        if (updErr) throw updErr;
      }

      setIsPublished(publish || isPublished);

      await supabase.from("refeicoes").delete().eq("dieta_id", currentDietaId);

      if (refeicoes.length > 0) {
        const { error: insErr } = await supabase.from("refeicoes").insert(
          refeicoes.map((r, i) => ({
            dieta_id: currentDietaId,
            nome: r.nome,
            horario: r.horario,
            ordem: i,
            descricao_ia: r.descricao_ia
          }))
        );
        if (insErr) throw insErr;
      }

      toast.success(publish ? "Dieta publicada para o aluno!" : "Rascunho salvo com sucesso!", { id: toastId });
      
      // Enviar notificação push se for publicado
      if (publish) {
        try {
          const { data: pushData, error: pushErr } = await supabase.functions.invoke("fcm-notifications", {
            body: {
              user_id: alunoId,
              title: "Sua Nova Dieta Chegou! 🍎",
              body: "Seu coach publicou seu novo plano alimentar. Dê uma olhada!",
            },
          });
          if (pushErr) throw pushErr;
          if (pushData?.skipped) {
            toast.message("Dieta publicada, mas o aluno ainda não ativou as notificações.");
          }
        } catch (pushErr) {
          console.error("Erro ao enviar push:", pushErr);
          toast.message("Dieta publicada. Push falhou — aluno pode não ter token ativo.");
        }
      }
    } catch (e: any) {
      toast.error("Erro ao salvar: " + e.message, { id: toastId });
    } finally {
      setSaving(false);
    }
  };

  const equilibrarMacros = async () => {
    if (!alunoId || refeicoes.length === 0) return;
    setAdjusting(true);
    const toastId = toast.loading("Ajustando quantidades para bater os macros...");

    try {
      // Buscamos a dieta para saber os alvos
      const { data: diet } = await supabase.from("dietas").select("*").eq("id", dietaId).maybeSingle();
      if (!diet) throw new Error("Dieta não encontrada para ajuste.");

      const { data, error } = await supabase.functions.invoke("gerar-dieta", {
        body: { 
          mode: "refine",
          aluno_id: alunoId,
          dieta_id: dietaId,
          kcal_alvo: diet.kcal_alvo,
          macros_alvo: diet.macros_alvo,
          prompt: iaCommand,
          refeicoes: refeicoes.map(r => ({ nome: r.nome, descricao: r.descricao_ia }))
        },
      });

      if (error) throw error;

      if (data?.refeicoes) {
        setRefeicoes(prev => prev.map((r, i) => ({
          ...r,
          descricao_ia: data.refeicoes[i]?.descricao_ia || r.descricao_ia
        })));
        if (data?.totais) {
          setMacrosCalculados({
            kcal: Math.round(data.totais.kcal || 0),
            proteina_g: Math.round(data.totais.proteina_g || 0),
            carboidrato_g: Math.round(data.totais.carboidrato_g || 0),
            lipideos_g: Math.round(data.totais.lipideos_g || 0),
          });
        }
        if (data?.recalculado) {
          toast.success(`Dieta ajustada: ${data.kcal_alvo} kcal • P${data.macros_alvo?.proteina_g}g C${data.macros_alvo?.carboidrato_g}g G${data.macros_alvo?.lipideos_g}g`, { id: toastId });
        } else {
          toast.success("Macros equilibrados com sucesso!", { id: toastId });
        }
      }
    } catch (e: any) {
      toast.error("Erro ao ajustar: " + e.message, { id: toastId });
    } finally {
      setAdjusting(false);
    }
  };

  const recalcularMacros = async () => {
    if (!alunoId || refeicoes.length === 0) {
      toast.error("Adicione refeições antes de recalcular.");
      return;
    }
    if (!dietaId && !isAvulso) {
      toast.error("Salve a dieta antes de recalcular.");
      return;
    }
    setRecalculating(true);
    const toastId = toast.loading("Recalculando macros a partir dos alimentos editados...");
    try {
      // Persiste edições atuais antes de recalcular quando existe dieta no banco.
      if (dietaId) {
        await supabase.from("refeicoes").delete().eq("dieta_id", dietaId);
        await supabase.from("refeicoes").insert(
          refeicoes.map((r, i) => ({
            dieta_id: dietaId,
            nome: r.nome,
            horario: r.horario,
            ordem: i,
            descricao_ia: r.descricao_ia,
          }))
        );
      }

      const { data, error } = await supabase.functions.invoke("gerar-dieta", {
        body: {
          mode: "recalc",
          aluno_id: alunoId,
          avulso: isAvulso,
          ...(dietaId ? { dieta_id: dietaId } : {}),
          refeicoes: refeicoes.map(r => ({ nome: r.nome, descricao: r.descricao_ia || "" })),
        },
      });
      if (error) throw error;
      if (data?.totais) {
        setMacrosCalculados({
          kcal: Math.round(data.totais.kcal || 0),
          proteina_g: Math.round(data.totais.proteina_g || 0),
          carboidrato_g: Math.round(data.totais.carboidrato_g || 0),
          lipideos_g: Math.round(data.totais.lipideos_g || 0),
        });
      }
      if (Array.isArray(data?.refeicoes)) {
        setMacroDetails(data.refeicoes.map((r: any) => ({
          nome: r.nome,
          kcal: Math.round(r.kcal || 0),
          proteina_g: Math.round(r.proteina_g || 0),
          carboidrato_g: Math.round(r.carboidrato_g || 0),
          lipideos_g: Math.round(r.lipideos_g || 0),
        })));
        setRefeicoes((prev) =>
          prev.map((r, i) => ({ ...r, descricao_ia: data.refeicoes[i]?.descricao_ia || r.descricao_ia }))
        );
      }
      toast.success("Macros recalculados com sucesso!", { id: toastId });
    } catch (e: any) {
      toast.error("Erro ao recalcular: " + e.message, { id: toastId });
    } finally {
      setRecalculating(false);
    }
  };

  const startVoice = () => {
    const SpeechRecognition = (window as any).SpeechRecognition || (window as any).webkitSpeechRecognition;
    if (!SpeechRecognition) {
      toast.error("Seu navegador não suporta reconhecimento de voz.");
      return;
    }

    if (isRecording) {
      recognitionRef.current?.stop();
      setIsRecording(false);
      return;
    }

    const recognition = new SpeechRecognition();
    recognition.lang = "pt-BR";
    recognition.continuous = true;
    recognition.interimResults = true;

    recognition.onstart = () => setIsRecording(true);
    recognition.onend = () => setIsRecording(false);
    recognition.onerror = () => setIsRecording(false);

    recognition.onresult = (event: any) => {
      const transcript = Array.from(event.results)
        .map((result: any) => result[0])
        .map((result: any) => result.transcript)
        .join("");
      
      setIaCommand(prev => (prev + " " + transcript).trim());
    };

    recognition.start();
    recognitionRef.current = recognition;
  };

  const autoTriggeredRef = useRef(false);
  useEffect(() => {
    if (
      searchParams.get("auto") === "true" &&
      alunoId &&
      !generating &&
      !loading &&
      !autoTriggeredRef.current &&
      perfil.peso_kg && perfil.altura_cm
    ) {
      const confirmAction = window.confirm("Deseja gerar a dieta agora com a IA?");
      if (confirmAction) {
        autoTriggeredRef.current = true;
        void gerarComIA(undefined, true);
      } else {
        autoTriggeredRef.current = true;
      }
    }
  }, [searchParams, alunoId, generating, loading, perfil.peso_kg, perfil.altura_cm, gerarComIA]);

  const baixarDietaPdf = async (theme: "dark" | "light" = "dark") => {
    if (refeicoes.length === 0) {
      toast.error("Adicione refeições antes de baixar.");
      return;
    }

    // Sempre recalcula antes de gerar PDF para usar a TACO e evitar totais antigos/heurísticos.
    let macrosPdf = macrosCalculados;
    let macroDetailsPdf = macroDetails;
    if (alunoId && refeicoes.length > 0) {
      const t = toast.loading("Calculando macros da dieta...");
      try {
        const { data } = await supabase.functions.invoke("gerar-dieta", {
          body: {
            mode: "recalc",
            aluno_id: alunoId,
            avulso: isAvulso,
            ...(dietaId ? { dieta_id: dietaId } : {}),
            refeicoes: refeicoes.map(r => ({ nome: r.nome, descricao: r.descricao_ia || "" })),
          },
        });
        if (data?.totais) {
          macrosPdf = {
            kcal: Math.round(data.totais.kcal || 0),
            proteina_g: Math.round(data.totais.proteina_g || 0),
            carboidrato_g: Math.round(data.totais.carboidrato_g || 0),
            lipideos_g: Math.round(data.totais.lipideos_g || 0),
          };
          setMacrosCalculados(macrosPdf);
        }
        if (Array.isArray(data?.refeicoes)) {
          macroDetailsPdf = data.refeicoes.map((r: any) => ({
            nome: r.nome,
            kcal: Math.round(r.kcal || 0),
            proteina_g: Math.round(r.proteina_g || 0),
            carboidrato_g: Math.round(r.carboidrato_g || 0),
            lipideos_g: Math.round(r.lipideos_g || 0),
          }));
          setMacroDetails(macroDetailsPdf);
        }
        toast.dismiss(t);
      } catch {
        toast.dismiss(t);
      }
    }

    const alunoNome = alunos.find((a) => a.id === alunoId)?.nome_completo?.replace(/\s*\(avulso\)$/i, "") || "";
    const PRIMARY = getTenantPrimaryRgb(tenant);
    const doc = new jsPDF({ unit: "mm", format: "a4" });
    const pageW = doc.internal.pageSize.getWidth();
    const pageH = doc.internal.pageSize.getHeight();

    // ==== PALETA por tema ====
    const isLight = theme === "light";
    const C = {
      bg: isLight ? [255, 255, 255] : [10, 10, 10],
      bgSoft: isLight ? [248, 248, 248] : [20, 20, 20],
      card: isLight ? [252, 252, 252] : [18, 18, 18],
      cardStroke: isLight ? [220, 220, 220] : [45, 45, 45],
      cellBg: isLight ? [245, 245, 245] : [12, 12, 12],
      cellBorder: isLight ? [225, 225, 225] : [40, 40, 40],
      pillBg: isLight ? [240, 240, 240] : [30, 30, 30],
      pillStroke: isLight ? [200, 200, 200] : [80, 80, 80],
      divider: isLight ? [200, 200, 200] : [60, 60, 60],
      text: isLight ? [15, 15, 15] : [255, 255, 255],
      textMute: isLight ? [95, 95, 95] : [180, 180, 180],
      textBody: isLight ? [20, 20, 20] : [235, 235, 235],
      metaLabel: isLight ? [110, 110, 110] : [160, 160, 160],
      fallbackBanner: isLight ? [235, 235, 235] : [30, 30, 30],
    } as const;

    // ==== FUNDO CINEMATOGRÁFICO ====
    doc.setFillColor(C.bg[0], C.bg[1], C.bg[2]);
    doc.rect(0, 0, pageW, pageH, "F");

    // Vinheta / faixa superior
    doc.setFillColor(C.bgSoft[0], C.bgSoft[1], C.bgSoft[2]);
    doc.rect(0, 0, pageW, 54, "F");

    // ==== HERO NETFLIX ====
    const logo = await loadImageDataUrl(tenant?.logo_url);
    // Faixa vermelha vertical à esquerda (marca Netflix-style)
    doc.setFillColor(PRIMARY[0], PRIMARY[1], PRIMARY[2]);
    doc.rect(0, 0, 4, pageH, "F");

    // Logo
    let heroX = 12;
    if (logo) {
      const targetH = 14;
      const ratio = logo.w / logo.h || 1;
      const targetW = Math.min(targetH * ratio, 32);
      try {
        const fmt = logo.dataUrl.startsWith("data:image/png") ? "PNG" : "JPEG";
        doc.addImage(logo.dataUrl, fmt, heroX, 10, targetW, targetH);
        heroX += targetW + 6;
      } catch {}
    }

    // Tag "ORIGINAL SERIES" style
    doc.setFillColor(PRIMARY[0], PRIMARY[1], PRIMARY[2]);
    doc.rect(heroX, 10, 34, 5, "F");
    doc.setTextColor(255, 255, 255);
    doc.setFont("helvetica", "bold");
    doc.setFontSize(7);
    doc.text("UM ORIGINAL ALPHA COACH", heroX + 17, 13.5, { align: "center" });

    // Título hero
    doc.setTextColor(C.text[0], C.text[1], C.text[2]);
    doc.setFont("helvetica", "bold");
    doc.setFontSize(28);
    doc.text("PLANO ALIMENTAR", heroX, 26);

    // Badge "METODOLOGIA ALPHA COACH · TEMPORADA 2026"
    doc.setFont("helvetica", "bold");
    doc.setFontSize(7);
    const methTxt = "METODOLOGIA ALPHA COACH  •  TEMPORADA 2026";
    const methW = doc.getTextWidth(methTxt) + 6;
    doc.setFillColor(PRIMARY[0], PRIMARY[1], PRIMARY[2]);
    doc.roundedRect(heroX, 29, methW, 5.5, 1, 1, "F");
    doc.setTextColor(255, 255, 255);
    doc.text(methTxt, heroX + methW / 2, 32.8, { align: "center" });

    // Barra atleta/coach
    doc.setDrawColor(PRIMARY[0], PRIMARY[1], PRIMARY[2]);
    doc.setLineWidth(0.6);
    doc.line(heroX, 37.5, pageW - 12, 37.5);

    // Atleta em destaque
    doc.setTextColor(C.text[0], C.text[1], C.text[2]);
    doc.setFont("helvetica", "bold");
    doc.setFontSize(11);
    const atletaLabel = alunoNome ? alunoNome.toUpperCase() : "ATLETA";
    doc.text(atletaLabel, heroX, 43.5);

    // Coach como badge outline com cor do tenant
    if (tenant?.nome) {
      const coachTxt = `COACH ${tenant.nome.toUpperCase()}`;
      doc.setFont("helvetica", "bold");
      doc.setFontSize(8);
      const cw = doc.getTextWidth(coachTxt) + 6;
      const cxb = pageW - 12 - cw;
      doc.setDrawColor(PRIMARY[0], PRIMARY[1], PRIMARY[2]);
      doc.setFillColor(PRIMARY[0], PRIMARY[1], PRIMARY[2]);
      doc.setLineWidth(0.4);
      doc.roundedRect(cxb, 39.5, cw, 5.5, 1, 1, "F");
      doc.setTextColor(255, 255, 255);
      doc.text(coachTxt, cxb + cw / 2, 43.3, { align: "center" });
    }

    let y = 52;

    // ==== METADATA PILLS (objetivo / peso / altura) ====
    const pills: string[] = [];
    if (perfil.objetivo) pills.push(String(perfil.objetivo).toUpperCase());
    if (perfil.peso_kg) pills.push(`${perfil.peso_kg} KG`);
    if (perfil.altura_cm) pills.push(`${perfil.altura_cm} CM`);
    if (perfil.tempo_treino) pills.push(String(perfil.tempo_treino).toUpperCase());

    if (pills.length) {
      let px = 12;
      doc.setFontSize(7.5);
      doc.setFont("helvetica", "bold");
      pills.forEach((p) => {
        const w = doc.getTextWidth(p) + 6;
        doc.setFillColor(C.pillBg[0], C.pillBg[1], C.pillBg[2]);
        doc.setDrawColor(C.pillStroke[0], C.pillStroke[1], C.pillStroke[2]);
        doc.roundedRect(px, y, w, 5.5, 1, 1, "FD");
        doc.setTextColor(C.text[0], C.text[1], C.text[2]);
        doc.text(p, px + w / 2, y + 3.8, { align: "center" });
        px += w + 2;
      });
      y += 9;
    }

    // ==== MACROS BAR ====
    if (macrosPdf) {
      const macros = [
        { l: "KCAL", v: `${macrosPdf.kcal}` },
        { l: "PROTEÍNA", v: `${macrosPdf.proteina_g}g` },
        { l: "CARBO", v: `${macrosPdf.carboidrato_g}g` },
        { l: "GORDURA", v: `${macrosPdf.lipideos_g}g` },
      ];
      const boxW = (pageW - 24 - 6) / 4;
      macros.forEach((m, i) => {
        const bx = 12 + i * (boxW + 2);
        doc.setFillColor(C.bgSoft[0], C.bgSoft[1], C.bgSoft[2]);
        doc.setDrawColor(C.divider[0], C.divider[1], C.divider[2]);
        doc.roundedRect(bx, y, boxW, 14, 1.5, 1.5, "FD");
        doc.setFillColor(PRIMARY[0], PRIMARY[1], PRIMARY[2]);
        doc.rect(bx, y, 1.5, 14, "F");
        doc.setTextColor(C.metaLabel[0], C.metaLabel[1], C.metaLabel[2]);
        doc.setFont("helvetica", "bold");
        doc.setFontSize(6.5);
        doc.text(m.l, bx + 4, y + 4);
        doc.setTextColor(C.text[0], C.text[1], C.text[2]);
        doc.setFontSize(13);
        doc.text(m.v, bx + 4, y + 11);
      });
      y += 18;
    }

    // Seção label
    doc.setTextColor(PRIMARY[0], PRIMARY[1], PRIMARY[2]);
    doc.setFont("helvetica", "bold");
    doc.setFontSize(8);
    doc.text("REFEIÇÕES DO DIA", 12, y);
    y += 4;
    doc.setDrawColor(C.divider[0], C.divider[1], C.divider[2]);
    doc.setLineWidth(0.2);
    doc.line(12, y, pageW - 12, y);
    y += 4;

    // ==== PRELOAD IMAGENS REFEIÇÕES + LOGO PLATAFORMA ====
    const mealDataUrls = await Promise.all(
      refeicoes.map((r) => loadImageDataUrl(mealImgFor(r.nome || ""))),
    );
    const platLogo = await loadImageDataUrl(platformLogo);

    // ==== MACROS POR REFEIÇÃO (valores reais calculados pela TACO) ====
    const perMealMacros = refeicoes.map((_, i) => {
      const detail = macroDetailsPdf?.[i];
      return {
        kcal: Math.round(detail?.kcal || 0),
        p: Math.round(detail?.proteina_g || 0),
        c: Math.round(detail?.carboidrato_g || 0),
        g: Math.round(detail?.lipideos_g || 0),
      };
    });

    // ==== CARDS REFEIÇÕES (grid 2 colunas) ====
    const footerH = 14;
    const available = pageH - y - footerH;
    const n = refeicoes.length;
    const cols = n <= 3 ? 1 : 2;
    const rows = Math.ceil(n / cols);
    const gap = 3;
    const cardW = (pageW - 24 - gap * (cols - 1)) / cols;
    const cardH = (available - gap * (rows - 1)) / rows;

    const bannerH = Math.min(18, cardH * 0.32); // banner com imagem
    const macrosH = 7;
    const padX = 4;
    const bodyTop = bannerH + macrosH + 2;

    // dynamic font size for descrição
    const maxLines = Math.max(
      1,
      ...refeicoes.map((r) => (r.descricao_ia || "—").split(/\n/).length),
    );
    let bodyFs = 11;
    while (bodyFs > 8) {
      const lineH = bodyFs * 0.45;
      const est = lineH * (maxLines + 1) + 3;
      if (est <= cardH - bodyTop - 3) break;
      bodyFs -= 0.5;
    }

    refeicoes.forEach((r, i) => {
      const col = i % cols;
      const row = Math.floor(i / cols);
      const cx = 12 + col * (cardW + gap);
      const cy = y + row * (cardH + gap);

      // Card bg
      doc.setFillColor(C.card[0], C.card[1], C.card[2]);
      doc.setDrawColor(C.cardStroke[0], C.cardStroke[1], C.cardStroke[2]);
      doc.roundedRect(cx, cy, cardW, cardH, 1.5, 1.5, "FD");

      // ==== BANNER com imagem da refeição ====
      const mealImg = mealDataUrls[i];
      if (mealImg) {
        try {
          const fmt = mealImg.dataUrl.startsWith("data:image/png") ? "PNG" : "JPEG";
          doc.addImage(mealImg.dataUrl, fmt, cx, cy, cardW, bannerH);
        } catch {}
      } else {
        doc.setFillColor(C.fallbackBanner[0], C.fallbackBanner[1], C.fallbackBanner[2]);
        doc.rect(cx, cy, cardW, bannerH, "F");
      }
      // overlay escuro para legibilidade
      try {
        const gs = (doc as any).GState ? new (doc as any).GState({ opacity: 0.55 }) : null;
        if (gs) (doc as any).setGState(gs);
      } catch {}
      doc.setFillColor(0, 0, 0);
      doc.rect(cx, cy, cardW, bannerH, "F");
      try {
        const gsOn = (doc as any).GState ? new (doc as any).GState({ opacity: 1 }) : null;
        if (gsOn) (doc as any).setGState(gsOn);
      } catch {}

      // Faixa vermelha lateral (marca Netflix)
      doc.setFillColor(PRIMARY[0], PRIMARY[1], PRIMARY[2]);
      doc.rect(cx, cy, 2, bannerH, "F");

      // EP nº e horário
      doc.setTextColor(255, 255, 255);
      doc.setFont("helvetica", "bold");
      doc.setFontSize(6.5);
      doc.text(`EP ${String(i + 1).padStart(2, "0")}`, cx + padX, cy + 4);
      if (r.horario) {
        doc.setFontSize(7);
        doc.text(r.horario.slice(0, 5), cx + cardW - padX, cy + 4, { align: "right" });
      }

      // Nome
      doc.setFontSize(11.5);
      const nome = (r.nome || "REFEIÇÃO").toUpperCase();
      const nomeLines = doc.splitTextToSize(nome, cardW - padX * 2);
      doc.text(nomeLines[0], cx + padX, cy + bannerH - 3);

      // ==== BARRA DE MACROS ====
      const my = cy + bannerH + 1;
      doc.setFillColor(C.cellBg[0], C.cellBg[1], C.cellBg[2]);
      doc.rect(cx, my, cardW, macrosH, "F");
      const macros = perMealMacros[i];
      const cells = [
        { l: "KCAL", v: `${macros.kcal}` },
        { l: "P", v: `${macros.p}g` },
        { l: "C", v: `${macros.c}g` },
        { l: "G", v: `${macros.g}g` },
      ];
      const cellW = cardW / cells.length;
      cells.forEach((cell, ci) => {
        const bx = cx + ci * cellW;
        if (ci > 0) {
          doc.setDrawColor(C.cellBorder[0], C.cellBorder[1], C.cellBorder[2]);
          doc.setLineWidth(0.15);
          doc.line(bx, my + 1, bx, my + macrosH - 1);
        }
        doc.setTextColor(PRIMARY[0], PRIMARY[1], PRIMARY[2]);
        doc.setFont("helvetica", "bold");
        doc.setFontSize(5.5);
        doc.text(cell.l, bx + cellW / 2, my + 2.6, { align: "center" });
        doc.setTextColor(C.text[0], C.text[1], C.text[2]);
        doc.setFontSize(8.5);
        doc.text(cell.v, bx + cellW / 2, my + 5.8, { align: "center" });
      });

      // ==== DESCRIÇÃO ====
      doc.setFontSize(bodyFs);
      const text = r.descricao_ia || "—";
      const rawLines = text.split(/\n/).flatMap((ln) =>
        doc.splitTextToSize(ln, cardW - padX * 2 - 3) as string[],
      );
      const lineH = bodyFs * 0.45;
      const maxTextH = cardH - bodyTop - 2;
      const maxLinesFit = Math.floor(maxTextH / lineH);
      const shownLines = rawLines.slice(0, Math.max(1, maxLinesFit));
      let ty = cy + bodyTop + 2;
      shownLines.forEach((ln) => {
        // bullet primário
        doc.setFillColor(PRIMARY[0], PRIMARY[1], PRIMARY[2]);
        doc.circle(cx + padX + 0.8, ty - 1.2, 0.7, "F");
        // separa "Alimento - quantidade" para destacar
        const m = ln.match(/^(.*?)([\s]*[-–—:][\s]*)(.+)$/);
        const startX = cx + padX + 3;
        if (m) {
          doc.setFont("helvetica", "bold");
          doc.setTextColor(C.text[0], C.text[1], C.text[2]);
          doc.text(m[1], startX, ty);
          const w1 = doc.getTextWidth(m[1]);
          doc.setFont("helvetica", "normal");
          doc.setTextColor(C.textBody[0], C.textBody[1], C.textBody[2]);
          doc.text(m[2] + m[3], startX + w1, ty);
        } else {
          doc.setFont("helvetica", "normal");
          doc.setTextColor(C.textBody[0], C.textBody[1], C.textBody[2]);
          doc.text(ln, startX, ty);
        }
        ty += lineH;
      });
    });

    // ==== RODAPÉ NETFLIX com logo plataforma ====
    doc.setFillColor(PRIMARY[0], PRIMARY[1], PRIMARY[2]);
    doc.rect(0, pageH - 10, pageW, 10, "F");
    // Logo plataforma à esquerda
    if (platLogo) {
      try {
        const targetH = 7;
        const ratio = platLogo.w / platLogo.h || 1;
        const targetW = Math.min(targetH * ratio, 20);
        const fmt = platLogo.dataUrl.startsWith("data:image/png") ? "PNG" : "JPEG";
        doc.addImage(platLogo.dataUrl, fmt, 4, pageH - 8.5, targetW, targetH);
      } catch {}
    }
    doc.setTextColor(255, 255, 255);
    doc.setFont("helvetica", "bold");
    doc.setFontSize(10);
    doc.text("ALPHA COACH PRO", pageW / 2, pageH - 5, { align: "center" });
    doc.setFont("helvetica", "normal");
    doc.setFontSize(6.5);
    doc.text("METODOLOGIA PREMIUM • TREINO • DIETA • EVOLUÇÃO", pageW / 2, pageH - 1.5, { align: "center" });
    doc.setFontSize(7);
    doc.text("alpha-coach.app", pageW - 4, pageH - 3.5, { align: "right" });

    // Garante uma página
    const total = (doc as any).getNumberOfPages?.() ?? doc.internal.pages.length - 1;
    for (let p = total; p > 1; p--) doc.deletePage(p);

    doc.save(`dieta_${(alunoNome || "aluno").replace(/[^a-z0-9]+/gi, "_").toLowerCase()}.pdf`);
    toast.success("Dieta baixada em PDF!");
  };


  return (
    <div className="min-h-screen bg-black text-white">
      <header className="border-b border-white/10 px-6 py-4 flex items-center justify-between sticky top-0 bg-black/95 backdrop-blur z-10">
        <div className="flex items-center gap-3">
          <AdminBackButton to={slug ? (alunoId ? `/${slug}/admin/atleta/${alunoId}` : `/${slug}/admin/atletas`) : "/site/admin/dieta"} />
          <h1 className="font-display text-2xl uppercase">Montar Dieta</h1>
          <span className="text-[10px] px-2 py-0.5 rounded bg-primary/20 text-primary uppercase font-bold tracking-widest border border-primary/30">IA Coach</span>
        </div>
      </header>

      <main className="max-w-4xl mx-auto p-6 space-y-6">
        <div className="bg-black/40 border border-white/10 rounded-2xl p-5 shadow-2xl backdrop-blur-sm">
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
          <div className="space-y-6">
            <div className="bg-black/40 border border-white/10 rounded-2xl p-5 shadow-2xl backdrop-blur-sm space-y-4">
              <h2 className="font-display text-xl uppercase">Dados para Cálculo</h2>
              <div className="grid md:grid-cols-2 gap-4">
                <div>
                  <Label>Objetivo</Label>
                  <select 
                    value={perfil.objetivo || "hipertrofia"} 
                    onChange={(e) => setPerfil({...perfil, objetivo: e.target.value})}
                    className="w-full mt-1 bg-secondary border border-border rounded-lg px-3 py-2 text-sm"
                  >
                    {TRAINING_GOALS.map(option => <option key={option.value} value={option.value}>{option.label}</option>)}
                  </select>
                </div>
                <div>
                  <Label>Nível</Label>
                  <select 
                    value={perfil.tempo_treino || "Intermediário"} 
                    onChange={(e) => setPerfil({...perfil, tempo_treino: e.target.value})}
                    className="w-full mt-1 bg-secondary border border-border rounded-lg px-3 py-2 text-sm"
                  >
                    <option value="Iniciante">Iniciante</option>
                    <option value="Intermediário">Intermediário</option>
                    <option value="Avançado">Avançado</option>
                    <option value="Atleta de Alto Nível">Atleta de Alto Nível</option>
                  </select>
                </div>
                <div>
                  <Label>Peso (kg)</Label>
                  <Input type="number" value={perfil.peso_kg || ""} onChange={(e) => setPerfil({...perfil, peso_kg: Number(e.target.value)})} />
                </div>
                <div>
                  <Label>Altura (cm)</Label>
                  <Input type="number" value={perfil.altura_cm || ""} onChange={(e) => setPerfil({...perfil, altura_cm: Number(e.target.value)})} />
                </div>
              </div>

              <div className="flex flex-col sm:flex-row gap-3 pt-4 border-t border-white/5">
                <Button 
                  variant="outline"
                  className="flex-1 h-12 border-white/10 hover:bg-white/5 hover:text-white transition-all duration-300 rounded-xl"
                  onClick={() => salvarPerfil()}
                  disabled={loading}
                >
                  <Save className="h-4 w-4 mr-2" />
                  Salvar Perfil
                </Button>
                <div className="flex flex-col flex-[2] gap-3">
                  <div className="space-y-2">
                    <Label className="text-[10px] uppercase tracking-widest text-muted-foreground flex items-center justify-between">
                      Comando para a IA (Opcional)
                      <span className="text-[9px] text-primary/60">Afeta toda a dieta</span>
                    </Label>
                    <div className="flex gap-2">
                      <div className="relative flex-1">
                        <Textarea 
                          value={iaCommand}
                          onChange={(e) => setIaCommand(e.target.value)}
                          placeholder="Ex: Limit aveia em 100g, remover castanhas, priorizar arroz..."
                          className="min-h-[80px] bg-black/40 border-white/10 text-sm"
                        />
                        <Button
                          variant="ghost"
                          size="icon"
                          className={`absolute bottom-2 right-2 h-8 w-8 rounded-full ${isRecording ? 'bg-red-600/20 text-red-500 animate-pulse' : 'text-muted-foreground hover:text-white'}`}
                          onClick={startVoice}
                        >
                          {isRecording ? <MicOff className="h-4 w-4" /> : <Mic className="h-4 w-4" />}
                        </Button>
                      </div>
                    </div>
                  </div>

                  <div className="flex flex-col sm:flex-row gap-2">
                    <Button 
                      className="flex-1 h-12 bg-red-600 hover:bg-red-700 text-white font-bold uppercase tracking-widest transition-all duration-300 rounded-xl shadow-[0_0_20px_rgba(220,38,38,0.2)]"
                      onClick={() => gerarComIA()}
                      disabled={generating}
                    >
                      {generating ? <Loader2 className="h-5 w-5 animate-spin mr-2" /> : <Sparkles className="h-5 w-5 mr-2" />}
                      {refeicoes.length > 0 ? "Refazer com IA" : "Gerar com IA"}
                    </Button>
                    <ImportPlanoIA
                      tipo="dieta"
                      tenantId={tenant?.id}
                      alunoId={alunoId}
                      disabled={generating}
                      onExtracted={async (data) => {
                        const refs = Array.isArray(data?.refeicoes) ? data.refeicoes : [];
                        if (refs.length === 0) {
                          toast.error("Nenhuma refeição encontrada no arquivo.");
                          return;
                        }
                        setDietaId(null);
                        setIsPublished(false);
                        const novasRefeicoes = refs.map((r: any, i: number) => {
                          const itens = Array.isArray(r?.itens) ? r.itens : [];
                          const descricao = r?.descricao || r?.descricao_ia || itens
                            .map((it: any) => {
                              const q = it?.quantidade_g;
                              return q ? `${it?.nome || ""} — ${q} g` : `${it?.nome || ""}`;
                            })
                            .filter(Boolean)
                            .join("\n");
                          return {
                            nome: r?.nome || `Refeição ${i + 1}`,
                            horario: r?.horario || "08:00:00",
                            descricao_ia: descricao,
                          };
                        });
                        setRefeicoes(novasRefeicoes);
                        let macrosFinais: { kcal: number; proteina_g: number; carboidrato_g: number; lipideos_g: number } | null = null;
                        let detalhesMacrosFinais: Array<{ nome: string; kcal: number; proteina_g: number; carboidrato_g: number; lipideos_g: number }> = [];
                        // Sempre recalcula a partir da tabela TACO; macros vindos da IA são ignorados para evitar variação.
                          const t = toast.loading("Calculando macros dos alimentos importados...");
                          try {
                            const { data: rec, error } = await supabase.functions.invoke("gerar-dieta", {
                              body: {
                                mode: "recalc",
                                aluno_id: alunoId,
                                avulso: isAvulso,
                                refeicoes: novasRefeicoes.map((r) => ({ nome: r.nome, descricao: r.descricao_ia || "" })),
                              },
                            });
                             if (error) throw error;
                             if (rec?.totais) {
                               macrosFinais = {
                                 kcal: Math.round(rec.totais.kcal || 0),
                                 proteina_g: Math.round(rec.totais.proteina_g || 0),
                                 carboidrato_g: Math.round(rec.totais.carboidrato_g || 0),
                                 lipideos_g: Math.round(rec.totais.lipideos_g || 0),
                               };
                               setMacrosCalculados(macrosFinais);
                               if (Array.isArray(rec?.refeicoes)) {
                                 detalhesMacrosFinais = rec.refeicoes.map((r: any) => ({
                                   nome: r.nome,
                                   kcal: Math.round(r.kcal || 0),
                                   proteina_g: Math.round(r.proteina_g || 0),
                                   carboidrato_g: Math.round(r.carboidrato_g || 0),
                                   lipideos_g: Math.round(r.lipideos_g || 0),
                                 }));
                                 setMacroDetails(detalhesMacrosFinais);
                               }
                               toast.success("Macros calculados a partir dos alimentos.", { id: t });
                             } else {
                               toast.dismiss(t);
                             }
                             // Reduz cada refeição para APENAS a opção usada no total (evita
                             // misturar "Opção 1" e "Opção 2" no PDF quando o plano original
                             // trazia alternativas).
                             const recRefs: any[] = Array.isArray(rec?.refeicoes) ? rec.refeicoes : [];
                             if (recRefs.length === novasRefeicoes.length) {
                               for (let i = 0; i < novasRefeicoes.length; i++) {
                                 const meal = recRefs[i];
                                 const opcoes: any[] = Array.isArray(meal?.opcoes) ? meal.opcoes : [];
                                 if (opcoes.length <= 1) continue;
                                 const selectedName = meal?.opcao_usada_no_total;
                                 const selected = opcoes.find((o) => o?.nome === selectedName) || opcoes[0];
                                 const itens: any[] = Array.isArray(selected?.itens) ? selected.itens : [];
                                 if (!itens.length) continue;
                                 const linhas = itens
                                   .map((it) => {
                                     const nome = (it?.alimento || it?.linha || "").toString().trim();
                                     const q = it?.quantidade_g;
                                     if (!nome) return "";
                                     return q ? `${nome} — ${q} g` : nome;
                                   })
                                   .filter(Boolean);
                                 if (linhas.length) {
                                   novasRefeicoes[i].descricao_ia = linhas.join("\n");
                                 }
                               }
                               setRefeicoes([...novasRefeicoes]);
                             }
                           } catch (e: any) {
                             toast.error("Não foi possível calcular macros: " + (e?.message || ""), { id: t });
                           }
                        if (data?.objetivo) setPerfil((p) => ({ ...p, objetivo: data.objetivo }));
                        // Kcal alvo escrito no documento tem prioridade quando o cálculo TACO não retornou nada.
                        const kcalDoc = Number(data?.kcal_alvo);
                        if (Number.isFinite(kcalDoc) && kcalDoc > 0 && !(macrosFinais?.kcal)) {
                          macrosFinais = {
                            kcal: Math.round(kcalDoc),
                            proteina_g: 0,
                            carboidrato_g: 0,
                            lipideos_g: 0,
                          };
                          setMacrosCalculados(macrosFinais);
                        }

                        // Persistência automática: aluno avulso — salva no dieta_json;
                        // aluno cadastrado — cria/atualiza a dieta como rascunho para não perder o import.
                        try {
                          if (isAvulso) {
                            await (supabase as any)
                              .from("avaliacao_avulsa_alunos")
                              .update({
                                dieta_json: {
                                  refeicoes: novasRefeicoes,
                                  kcal_alvo: macrosFinais?.kcal ?? 0,
                                  macros_alvo: {
                                    proteina_g: macrosFinais?.proteina_g ?? 0,
                                    carboidrato_g: macrosFinais?.carboidrato_g ?? 0,
                                    lipideos_g: macrosFinais?.lipideos_g ?? 0,
                                  },
                                  macro_details: detalhesMacrosFinais,
                                  objetivo: data?.objetivo || perfil.objetivo,
                                },
                              })
                              .eq("id", alunoId);
                            toast.success("Dieta importada salva automaticamente.");
                          } else if (alunoId) {
                            const dietPayload: any = {
                              user_id: alunoId,
                              objetivo: data?.objetivo || perfil.objetivo,
                              is_published: false,
                              kcal_alvo: macrosFinais?.kcal ?? 0,
                              macros_alvo: macrosFinais
                                ? {
                                    proteina_g: macrosFinais.proteina_g,
                                    carboidrato_g: macrosFinais.carboidrato_g,
                                    lipideos_g: macrosFinais.lipideos_g,
                                    badge: "Calculado pelos alimentos",
                                  }
                                : {},
                            };
                            const { data: novaDieta, error: dErr } = await supabase
                              .from("dietas")
                              .insert(dietPayload)
                              .select()
                              .single();
                            if (!dErr && novaDieta) {
                              setDietaId(novaDieta.id);
                              const rows = novasRefeicoes.map((r, i) => ({
                                dieta_id: novaDieta.id,
                                nome: r.nome,
                                horario: r.horario,
                                descricao_ia: r.descricao_ia,
                                ordem: i,
                              }));
                              if (rows.length) await supabase.from("refeicoes").insert(rows as any);
                              toast.success("Dieta importada salva como rascunho.");
                            }
                          }
                        } catch (e: any) {
                          console.error("[AdminMontarDieta] auto-save import falhou:", e);
                        }
                      }}
                    />
                  </div>
                </div>
              </div>
            </div>

            <div className="bg-black/40 border border-white/10 rounded-2xl p-5 shadow-2xl backdrop-blur-sm space-y-4">
              <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4">
                <div className="flex items-center gap-2">
                  <h2 className="font-display text-xl uppercase">Editor de Dieta</h2>
                  {isPublished ? (
                    <span className="text-[9px] px-2 py-0.5 rounded bg-green-500/20 text-green-500 uppercase font-bold border border-green-500/30">Publicada</span>
                  ) : (
                    <span className="text-[9px] px-2 py-0.5 rounded bg-yellow-500/20 text-yellow-500 uppercase font-bold border border-yellow-500/30">Rascunho</span>
                  )}
                </div>
                <div className="flex flex-wrap gap-2">
                  <Button variant="outline" size="sm" onClick={addRefeicao}>
                    <Plus className="h-4 w-4 mr-1" /> Refeição
                  </Button>
                  <Button variant="outline" size="sm" onClick={recalcularMacros} disabled={recalculating || (!dietaId && !isAvulso)} className="border-emerald-500/50 text-emerald-500 hover:bg-emerald-500/10">
                    {recalculating ? <Loader2 className="h-4 w-4 animate-spin mr-1" /> : <Calculator className="h-4 w-4 mr-1" />}
                    Recalcular Macros
                  </Button>
                  <Button variant="outline" size="sm" onClick={equilibrarMacros} disabled={adjusting || !dietaId} className="border-primary/50 text-primary hover:bg-primary/10">
                    {adjusting ? <Loader2 className="h-4 w-4 animate-spin mr-1" /> : <Sparkles className="h-4 w-4 mr-1" />}
                    Equilibrar Macros
                  </Button>
                  <Button size="sm" onClick={() => salvarPrescricaoDieta(false)} disabled={saving || !alunoId || (isAvulso && refeicoes.length === 0)} className="bg-secondary hover:bg-secondary/80">
                    {saving ? <Loader2 className="h-4 w-4 animate-spin mr-1" /> : <Save className="h-4 w-4 mr-1" />}
                    {isAvulso ? "Salvar Dieta" : "Salvar Rascunho"}
                  </Button>
                  {!isAvulso && (
                    <Button size="sm" onClick={() => salvarPrescricaoDieta(true)} disabled={saving || !alunoId} className="bg-primary hover:bg-primary/90">
                      {saving ? <Loader2 className="h-4 w-4 animate-spin mr-1" /> : <Send className="h-4 w-4 mr-1" />}
                      Enviar para Aluno
                    </Button>
                  )}
                  <Button size="sm" variant="outline" onClick={() => baixarDietaPdf("dark")} disabled={refeicoes.length === 0} className="border-white/20 text-white hover:bg-white/10">
                    <FileDown className="h-4 w-4 mr-1" />
                    PDF Escuro
                  </Button>
                  <Button size="sm" variant="outline" onClick={() => baixarDietaPdf("light")} disabled={refeicoes.length === 0} className="border-white/40 bg-white text-black hover:bg-white/90">
                    <FileDown className="h-4 w-4 mr-1" />
                    PDF Claro
                  </Button>
                </div>
              </div>

              {macrosCalculados && (
                <div className="rounded-xl border border-emerald-500/40 bg-emerald-500/5 p-3">
                  <div className="text-[10px] uppercase tracking-widest text-emerald-500 font-bold mb-2 flex items-center gap-1">
                    <Calculator className="h-3 w-3" /> Macros recalculados (com base nos alimentos editados)
                  </div>
                  <div className="grid grid-cols-4 gap-2 text-center">
                    <div><div className="font-display text-xl">{macrosCalculados.kcal}</div><div className="text-[9px] uppercase text-muted-foreground">kcal</div></div>
                    <div><div className="font-display text-xl text-emerald-400">{macrosCalculados.proteina_g}g</div><div className="text-[9px] uppercase text-muted-foreground">Proteína</div></div>
                    <div><div className="font-display text-xl text-yellow-400">{macrosCalculados.carboidrato_g}g</div><div className="text-[9px] uppercase text-muted-foreground">Carbo</div></div>
                    <div><div className="font-display text-xl text-red-400">{macrosCalculados.lipideos_g}g</div><div className="text-[9px] uppercase text-muted-foreground">Gordura</div></div>
                  </div>
                </div>
              )}

              {refeicoes.length === 0 ? (
                <div className="bg-secondary/20 border border-dashed border-border rounded-xl p-8 text-center text-muted-foreground">
                  Nenhuma refeição definida. Use a IA acima ou adicione manualmente.
                </div>
              ) : (
                <div className="space-y-4">
                  {refeicoes.map((r, i) => (
                    <div key={i} className="bg-secondary/40 border border-border rounded-xl p-4 space-y-3 relative group">
                      <Button 
                        variant="ghost" 
                        size="icon" 
                        className="absolute top-2 right-2 h-8 w-8 text-destructive opacity-0 group-hover:opacity-100 transition-opacity"
                        onClick={() => removeRefeicao(i)}
                      >
                        <Trash2 className="h-4 w-4" />
                      </Button>
                      
                      <div className="grid sm:grid-cols-2 gap-4">
                        <div className="space-y-2">
                          <Label className="text-[10px] uppercase tracking-widest text-muted-foreground">Nome da Refeição</Label>
                          <Input value={r.nome} onChange={e => updateRefeicao(i, { nome: e.target.value })} placeholder="Ex: Café da Manhã" />
                        </div>
                        <div className="space-y-2">
                          <Label className="text-[10px] uppercase tracking-widest text-muted-foreground">Horário</Label>
                          <Input type="time" value={r.horario?.slice(0, 5)} onChange={e => updateRefeicao(i, { horario: e.target.value })} />
                        </div>
                      </div>

                      <div className="space-y-2">
                        <Label className="text-[10px] uppercase tracking-widest text-muted-foreground">Alimentos e Quantidades</Label>
                        <Textarea 
                          value={r.descricao_ia || ""} 
                          onChange={e => updateRefeicao(i, { descricao_ia: e.target.value })} 
                          placeholder="Ex: 100g de Frango, 200g de Arroz..."
                          className="min-h-[100px] bg-black/20"
                        />
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        )}
      </main>
    </div>
  );
};

export default AdminMontarDieta;