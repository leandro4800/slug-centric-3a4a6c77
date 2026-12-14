import { ArrowUpRight, ArrowRight } from 'lucide-react';
import { partnerSlides } from '@/lib/partner-deck';
import SlideLayout from './SlideLayout';
export default function PartnerSlide({ index }: { index: number }) {
  const slide = partnerSlides[index];
  return <SlideLayout>
    <header className="slide-header"><span className="slide-chrome slide-wordmark">ALPHA<span>COACH</span></span><span className="slide-kicker">{slide.kicker}</span></header>
    <main className={slide.kind === 'cover' ? 'slide-main slide-cover' : 'slide-main'}>
      <div className="slide-heading"><p className="slide-kicker slide-eyebrow">{index === 0 ? 'O futuro do acompanhamento profissional' : `Visão de parceria / ${String(index + 1).padStart(2, '0')}`}</p><h1 className={slide.kind === 'cover' ? 'slide-title-lg' : 'slide-title'}>{slide.title}</h1><p className="slide-body-lg slide-subheading">{slide.subtitle}</p></div>
      <div className={`slide-cards ${slide.cards.length === 4 ? 'slide-four' : ''} ${slide.kind === 'flow' ? 'slide-flow' : ''}`}>
        {slide.cards.map((card, i) => <section className="slide-card" key={card.title}><span className="slide-badge">{String(i + 1).padStart(2, '0')}{slide.kind === 'flow' && <ArrowRight size={30} />}</span><h2 className="slide-subtitle">{card.title}</h2><p className="slide-body">{card.body}</p></section>)}
      </div>
    </main>
    <footer className="slide-footer"><span>MARCA · GESTÃO · EVOLUÇÃO</span><span>alpha-coach.app <ArrowUpRight size={22} /></span><span className="slide-page">{String(index + 1).padStart(2, '0')} / {partnerSlides.length}</span></footer>
  </SlideLayout>;
}
