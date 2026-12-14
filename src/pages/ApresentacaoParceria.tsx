import { useEffect, useRef, type CSSProperties } from 'react';
import { Link } from 'react-router-dom';
import {
  Activity,
  ArrowDown,
  ArrowRight,
  ArrowUpRight,
  BarChart3,
  Check,
  Copy,
  Dumbbell,
  Fingerprint,
  Layers3,
  MessageCircle,
  Sparkles,
  Swords,
  TrendingUp,
  Users,
  Utensils,
  Video,
} from 'lucide-react';
import { toast } from 'sonner';
import { useReveal } from '@/hooks/use-reveal';

const segments = [
  {
    icon: Dumbbell,
    number: '01',
    title: 'Personal trainers e coaches',
    body: 'O coach monta os treinos, anexa vídeos e acompanha as séries registradas por cada aluno. O histórico de cargas e as fotos de check-in ficam no mesmo lugar.',
  },
  {
    icon: Utensils,
    number: '02',
    title: 'Nutricionistas',
    body: 'As dietas são organizadas por refeição. Medidas, peso, fotos e check-ins ajudam o profissional a acompanhar a rotina entre uma consulta e outra.',
  },
  {
    icon: Swords,
    number: '03',
    title: 'Centros de lutas',
    body: 'O CT Virtual reúne aulas em vídeo por modalidade e nível. Os treinos também podem ser prescritos para cada luta que o aluno pratica.',
  },
  {
    icon: Activity,
    number: '04',
    title: 'Boxes de CrossFit',
    body: 'O box publica WODs por turma. O aluno registra resultados, usa o cronômetro e acompanha rankings e recordes no app.',
  },
];

const journey = [
  {
    title: 'O profissional prepara',
    body: 'Cadastra alunos, monta treinos ou dietas e escolhe os conteúdos que cada pessoa pode acessar.',
  },
  {
    title: 'O aluno coloca em prática',
    body: 'Abre o app para seguir as orientações, registrar cargas e repetições, enviar check-ins e assistir às aulas.',
  },
  {
    title: 'Os registros voltam ao painel',
    body: 'O profissional consulta o histórico e a evolução antes de decidir o próximo ajuste no acompanhamento.',
  },
];

const features = [
  {
    icon: Dumbbell,
    title: 'Treino',
    body: 'Exercícios, vídeos, séries, cargas, repetições e descanso. O aluno registra o que fez e pode corrigir um valor digitado errado.',
    className: 'ps-feature-wide',
  },
  {
    icon: Utensils,
    title: 'Nutrição',
    body: 'Refeições e informações nutricionais ficam organizadas no app. O acompanhamento corporal reúne peso, medidas e fotos.',
  },
  {
    icon: BarChart3,
    title: 'Evolução',
    body: 'O painel do atleta reúne métricas de treino e evolução corporal. O coach consulta as mesmas informações no acompanhamento do aluno.',
    className: 'ps-feature-half',
  },
  {
    icon: MessageCircle,
    title: 'Comunidade',
    body: 'Feed, stories e mensagens diretas ficam dentro do ambiente do profissional. O Direct aceita áudio, reações e respostas a stories.',
    className: 'ps-feature-half',
  },
  {
    icon: Video,
    title: 'Conteúdo em vídeo',
    body: 'O profissional usa vídeos para orientar exercícios e aulas. Nos centros de lutas, as aulas podem ser separadas por modalidade e nível.',
    className: 'ps-feature-wide',
  },
  {
    icon: Fingerprint,
    title: 'Marca do profissional',
    body: 'Logo e cores deixam o ambiente com a identidade de cada negócio. Os recursos mudam conforme o segmento atendido.',
  },
];

const managementItems = [
  'Receita por período e produto',
  'Ticket médio e renovações',
  'Inadimplência',
  'Despesas avulsas e fixas',
  'Lucro e margem',
  'Ponto de equilíbrio',
  'CAC e LTV',
  'Retenção e permanência',
];

const expansion = [
  {
    number: '01',
    title: 'Escolher um recorte',
    body: 'A consultoria pode indicar quais profissionais atende e quais dificuldades aparecem com mais frequência. Isso ajuda a escolher o primeiro segmento da apresentação.',
  },
  {
    number: '02',
    title: 'Mostrar o produto em uso',
    body: 'Uma demonstração com situações reais facilita a conversa: montar um treino, acompanhar um aluno e consultar os números do negócio.',
  },
  {
    number: '03',
    title: 'Testar com um grupo inicial',
    body: 'As partes podem combinar um grupo, um prazo e a forma de acompanhar a configuração e o uso da plataforma.',
  },
  {
    number: '04',
    title: 'Avaliar os próximos passos',
    body: 'A adesão e o uso do produto ajudam a decidir se faz sentido ampliar a iniciativa ou ajustar a abordagem.',
  },
];

export default function ApresentacaoParceria() {
  useEffect(() => {
    const previousTitle = document.title;
    document.title = 'Alpha Coach | Como a plataforma funciona';
    const viewport = document.querySelector<HTMLMetaElement>('meta[name="viewport"]');
    const previousViewport = viewport?.content;
    if (viewport) viewport.content = 'width=device-width, initial-scale=1.0, viewport-fit=cover';

    return () => {
      document.title = previousTitle;
      if (viewport && previousViewport !== undefined) viewport.content = previousViewport;
    };
  }, []);

  const rootRef = useRef<HTMLDivElement>(null);
  useReveal(rootRef, []);

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(`${window.location.origin}/site/apresentacao`);
      toast.success('Link da página copiado.');
    } catch {
      toast.error('Não foi possível copiar. Use o endereço do navegador.');
    }
  };

  return (
    <div className="partner-site" ref={rootRef}>
      <header className="ps-header">
        <div className="ps-header-inner">
          <a href="#inicio" className="ps-logo" aria-label="Alpha Coach, voltar ao início">
            ALPHA<span>COACH</span>
          </a>
          <nav aria-label="Seções da apresentação">
            <a href="#plataforma">Para quem é</a>
            <a href="#como-funciona">Como funciona</a>
            <a href="#conteudo">Recursos</a>
            <a href="#expansao">Expansão</a>
          </nav>
          <button type="button" className="ps-share" onClick={copy}>
            <Copy size={16} aria-hidden="true" />
            Copiar link
          </button>
        </div>
      </header>

      <main>
        <section id="inicio" className="ps-hero">
          <div className="ps-container ps-hero-grid">
            <div className="ps-hero-copy" data-reveal>
              <p className="ps-eyebrow">APRESENTAÇÃO INSTITUCIONAL</p>
              <h1>A rotina do aluno e a gestão do profissional, no mesmo lugar.</h1>
              <p className="ps-lead">
                A Alpha Coach reúne treino, nutrição, conteúdo e acompanhamento em um app com a marca de cada profissional.
              </p>
              <div className="ps-hero-actions">
                <a className="ps-cta" href="#como-funciona">
                  Ver como funciona <ArrowRight size={20} aria-hidden="true" />
                </a>
                <a className="ps-text-link" href="#parceria">
                  Conversar sobre parceria <ArrowUpRight size={18} aria-hidden="true" />
                </a>
              </div>
              <p className="ps-hero-note">Para personal trainers, nutricionistas, centros de lutas e boxes de CrossFit.</p>
            </div>

            <aside className="ps-ecosystem" data-reveal="right" style={{ "--d": 2 } as CSSProperties} aria-label="O que o profissional e o aluno encontram na plataforma">
              <div className="ps-ecosystem-head">
                <span>ALPHA COACH</span>
                <span>DOIS LADOS, UM HISTÓRICO</span>
              </div>
              <article className="ps-persona ps-persona-coach">
                <div className="ps-persona-icon"><Users size={24} aria-hidden="true" /></div>
                <p className="ps-persona-kicker">NO PAINEL DO PROFISSIONAL</p>
                <h2>Planejar e acompanhar</h2>
                <ul>
                  <li>Alunos, treinos e dietas</li>
                  <li>Evolução e conteúdos</li>
                  <li>Receitas e despesas</li>
                </ul>
              </article>
              <div className="ps-ecosystem-link" aria-hidden="true">
                <span />
                <ArrowDown size={20} />
                <span />
              </div>
              <article className="ps-persona ps-persona-student">
                <div className="ps-persona-icon"><Activity size={24} aria-hidden="true" /></div>
                <p className="ps-persona-kicker">NO APP DO ALUNO</p>
                <h2>Praticar e registrar</h2>
                <ul>
                  <li>Treino do dia e aulas</li>
                  <li>Check-ins e fotos</li>
                  <li>Comunidade e mensagens</li>
                </ul>
              </article>
            </aside>
          </div>
        </section>

        <div className="ps-segment-strip" aria-label="Segmentos atendidos">
          <div className="ps-container">
            <span>PERSONAL & COACHES</span>
            <span>NUTRICIONISTAS</span>
            <span>CENTROS DE LUTAS</span>
            <span>BOXES DE CROSSFIT</span>
          </div>
        </div>

        <section id="plataforma" className="ps-section ps-container">
          <div className="ps-section-heading" data-reveal>
            <p className="ps-eyebrow">01 / PARA QUEM É</p>
            <h2>Cada segmento tem uma rotina diferente.</h2>
            <p>
              A plataforma adapta os recursos ao trabalho de cada profissional. Um box publica WODs por turma; um centro de lutas organiza conteúdos por modalidade. O personal e o nutricionista acompanham prescrições e check-ins.
            </p>
          </div>
          <div className="ps-segment-grid">
            {segments.map(({ icon: Icon, number, title, body }, i) => (
              <article className="ps-segment-card" key={title} data-reveal style={{ "--d": i % 2 } as CSSProperties}>
                <div className="ps-card-topline">
                  <Icon size={27} aria-hidden="true" />
                  <span>{number}</span>
                </div>
                <h3>{title}</h3>
                <p>{body}</p>
              </article>
            ))}
          </div>
        </section>

        <section id="como-funciona" className="ps-section ps-section-dark">
          <div className="ps-container ps-journey-layout">
            <div className="ps-section-heading" data-reveal>
              <p className="ps-eyebrow">02 / COMO FUNCIONA</p>
              <h2>O que foi orientado encontra o que foi realizado.</h2>
              <p>
                O aluno registra suas atividades no app. Essas informações voltam ao painel e ajudam o profissional no acompanhamento.
              </p>
            </div>
            <div className="ps-journey">
              {journey.map((item, index) => (
                <article className="ps-journey-step" key={item.title} data-reveal style={{ "--d": index } as CSSProperties}>
                  <span className="ps-step-number">0{index + 1}</span>
                  <div>
                    <h3>{item.title}</h3>
                    <p>{item.body}</p>
                  </div>
                </article>
              ))}
            </div>
          </div>
        </section>

        <section id="conteudo" className="ps-section ps-container">
          <div className="ps-section-heading ps-heading-split" data-reveal>
            <div>
              <p className="ps-eyebrow">03 / RECURSOS</p>
              <h2>O que entra no app.</h2>
            </div>
            <p>
              Prescrição, execução, conteúdo e relacionamento ficam disponíveis conforme o segmento e a configuração de cada profissional.
            </p>
          </div>
          <div className="ps-feature-grid">
            {features.map(({ icon: Icon, title, body, className }, i) => (
              <article className={`ps-feature-card ${className ?? ''}`} key={title} data-reveal style={{ "--d": i % 2 } as CSSProperties}>
                <Icon className="ps-icon" size={28} aria-hidden="true" />
                <h3>{title}</h3>
                <p>{body}</p>
              </article>
            ))}
          </div>
        </section>

        <section id="gestao" className="ps-section ps-management-section">
          <div className="ps-container ps-management-layout">
            <div className="ps-section-heading" data-reveal>
              <p className="ps-eyebrow">04 / GESTÃO</p>
              <h2>O painel também mostra os números do negócio.</h2>
              <p>
                Receitas, despesas e histórico dos alunos alimentam os indicadores. O profissional pode consultar cobranças, lançar custos e acompanhar o resultado por período.
              </p>
              <div className="ps-callout" data-reveal>
                <TrendingUp size={24} aria-hidden="true" />
                <p>O assistente reúne alertas sobre alunos e pagamentos para ajudar o coach a decidir onde agir.</p>
              </div>
            </div>
            <div className="ps-management-board" data-reveal="right">
              <div className="ps-board-heading">
                <Layers3 size={22} aria-hidden="true" />
                <span>MEU NEGÓCIO</span>
              </div>
              <div className="ps-management-list">
                {managementItems.map((item) => (
                  <div key={item}><Check size={17} aria-hidden="true" />{item}</div>
                ))}
              </div>
              <p className="ps-board-note">Alunos gratuitos ficam fora das métricas financeiras.</p>
            </div>
          </div>
        </section>

        <section className="ps-section ps-container ps-ai">
          <div className="ps-ai-mark" data-reveal="zoom"><Sparkles size={30} aria-hidden="true" /></div>
          <div className="ps-section-heading" data-reveal>
            <p className="ps-eyebrow">05 / INTELIGÊNCIA ARTIFICIAL</p>
            <h2>Ajuda para produzir e organizar. A decisão continua com o profissional.</h2>
            <p>
              A IA apoia a elaboração de treinos e dietas e responde perguntas sobre os dados do negócio. Ela não substitui a avaliação profissional, e o assistente não envia mensagens aos alunos por conta própria.
            </p>
          </div>
        </section>

        <section id="expansao" className="ps-section ps-section-tinted">
          <div className="ps-container">
            <div className="ps-section-heading ps-heading-split" data-reveal>
              <div>
                <p className="ps-eyebrow">06 / EXPANSÃO</p>
                <h2>Uma parceria pode começar por um recorte.</h2>
              </div>
              <p>
                A consultoria conhece seu público. A Alpha Coach traz o produto e a experiência de uso. O primeiro passo é descobrir onde essas duas frentes se encontram.
              </p>
            </div>
            <div className="ps-expansion-list">
              {expansion.map((item, i) => (
                <article key={item.number} data-reveal style={{ "--d": i % 2 } as CSSProperties}>
                  <span className="ps-step-number">{item.number}</span>
                  <div>
                    <h3>{item.title}</h3>
                    <p>{item.body}</p>
                  </div>
                  <ArrowUpRight size={23} aria-hidden="true" />
                </article>
              ))}
            </div>
          </div>
        </section>

        <section id="parceria" className="ps-section ps-container ps-partnership">
          <div className="ps-partnership-copy" data-reveal>
            <p className="ps-eyebrow">07 / PRÓXIMA CONVERSA</p>
            <h2>O formato da parceria será definido em conjunto.</h2>
          </div>
          <div className="ps-partnership-detail" data-reveal style={{ "--d": 1 } as CSSProperties}>
            <p>
              Podemos começar por uma demonstração e pelo público que a consultoria já atende. A atuação de cada parte, as responsabilidades e as condições comerciais ficam para uma conversa posterior.
            </p>
            <Link to="/site" className="ps-cta">
              Conhecer a Alpha Coach <ArrowUpRight size={20} aria-hidden="true" />
            </Link>
          </div>
        </section>
      </main>

      <footer className="ps-footer">
        <div className="ps-container">
          <a href="#inicio" className="ps-logo">ALPHA<span>COACH</span></a>
          <p>Plataforma para profissionais, alunos e possíveis parceiros.</p>
          <a href="#inicio">Voltar ao início <ArrowUpRight size={15} aria-hidden="true" /></a>
        </div>
      </footer>
    </div>
  );
}
