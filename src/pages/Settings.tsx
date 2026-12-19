import React from 'react';
import { Link } from 'react-router-dom';
import {
  ArrowLeft,
  CalendarClock,
  ChevronRight,
  CreditCard,
  Eye,
  Info,
  Package,
  Receipt,
  Settings as SettingsIcon,
  ShieldCheck,
  Users,
} from 'lucide-react';
import { UserWithPlan } from '../types';

export default function Settings({ user }: { user: UserWithPlan }) {
  const items = [
    {
      to: '/acessos',
      title: 'Acessos e convites',
      text: 'Cadastrar organizações, convidar treinadores e vincular o acesso dos alunos.',
      icon: Users,
    },
    ...(user.platformAdmin
      ? [
          {
            to: '/assinaturas#planos',
            title: 'Planos e pacotes',
            text: 'Criar pacotes para alunos e treinadores (sem valor fixo obrigatório), com duração e limite de atletas.',
            icon: Package,
          },
          {
            to: '/assinaturas#liberacoes',
            title: 'Liberações e assinaturas',
            text: 'Vincular plano, liberar testes e cortesias, renovar ou suspender assinaturas.',
            icon: ShieldCheck,
          },
          {
            to: '/assinaturas#cobrancas',
            title: 'Cobranças e vencimentos',
            text: 'Consultar assinaturas pendentes, vencidas e próximas de vencer.',
            icon: CalendarClock,
          },
          {
            to: '/assinaturas#pagamentos',
            title: 'Pagamentos e recebimentos',
            text: 'Registrar pagamentos confirmados e consultar o histórico financeiro.',
            icon: Receipt,
          },
          {
            to: '/supervisao',
            title: 'Supervisão e mentoria',
            text: 'Acompanhar os atletas e as prescrições das organizações vinculadas.',
            icon: Eye,
          },
        ]
      : [
          {
            to: '/assinaturas',
            title: 'Minha assinatura',
            text: 'Consultar seu plano, prazo de acesso e histórico de pagamentos.',
            icon: CreditCard,
          },
        ]),
  ];

  return (
    <main className="lb-cfg-shell">
      <div className="lb-cfg-inner">
        <header className="lb-cfg-header">
          <Link to="/hub" className="lb-cfg-back">
            <ArrowLeft className="w-4 h-4" />
            Voltar ao aplicativo
          </Link>
          <div className="lb-cfg-title-group">
            <div className="lb-cfg-icon-badge" aria-hidden="true">
              <SettingsIcon className="w-5 h-5" />
            </div>
            <div>
              <h1 className="lb-cfg-title">Configurações</h1>
              <p className="lb-cfg-subtitle">
                Gerencie acessos, planos, liberações financeiras e supervisão em um só lugar.
              </p>
            </div>
          </div>
        </header>

        <section className="lb-cfg-nav-grid" aria-label="Áreas de configuração">
          {items.map((item) => {
            const Icon = item.icon;
            return (
              <Link key={item.to} to={item.to} className="lb-cfg-nav-card">
                <div className="lb-cfg-nav-card-top">
                  <div className="lb-cfg-nav-icon" aria-hidden="true">
                    <Icon className="w-5 h-5" />
                  </div>
                  <ChevronRight className="w-4 h-4 lb-cfg-nav-arrow" aria-hidden="true" />
                </div>
                <div>
                  <h2 className="lb-cfg-nav-title">{item.title}</h2>
                  <p className="lb-cfg-nav-text">{item.text}</p>
                </div>
              </Link>
            );
          })}
        </section>

        <aside className="lb-cfg-banner is-info">
          <Info className="w-4 h-4 shrink-0 mt-0.5" aria-hidden="true" />
          <p>
            Nesta etapa, os recebimentos são confirmados manualmente. O pagamento online automático será integrado depois.
          </p>
        </aside>
      </div>
    </main>
  );
}
