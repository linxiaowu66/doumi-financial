"use client";

import Link from "next/link";
import {
  AimOutlined,
  AlertOutlined,
  ArrowRightOutlined,
  BookOutlined,
  CheckCircleFilled,
  ExperimentOutlined,
  GithubOutlined,
  GlobalOutlined,
  LineChartOutlined,
  LockOutlined,
  PieChartOutlined,
  RobotOutlined,
  SafetyCertificateOutlined,
  SyncOutlined,
  TeamOutlined,
} from "@ant-design/icons";
import { SITE } from "@/lib/site";

/* ---------- 示例数据：全部为占位成员和示例金额 ---------- */

const allocation = [
  { label: "权益", current: 46.2, target: 40, color: "#60a5fa" },
  { label: "固收", current: 24.8, target: 30, color: "#34d399" },
  { label: "黄金", current: 4.1, target: 5, color: "#fbbf24" },
  { label: "现金流", current: 24.9, target: 25, color: "#a78bfa" },
];

const planItems = [
  { tag: "再平衡", tone: "emerald", title: "固收低配 5.2 个百分点", detail: "在 成员A 的「稳健组合」分批买入 ¥12,000，使用其可动用现金" },
  { tag: "止损", tone: "rose", title: "示例主题基金跌破成本 15%", detail: "刚跌破止损线，建议减仓 50%；跳过即视为本轮继续持有" },
  { tag: "护栏", tone: "amber", title: "现金安全垫检查通过", detail: "可动用现金（不含个人养老金）高于安全垫，允许新增买入" },
];

const toneClass: Record<string, string> = {
  emerald: "bg-emerald-400/10 text-emerald-300 ring-emerald-400/30",
  rose: "bg-rose-400/10 text-rose-300 ring-rose-400/30",
  amber: "bg-amber-400/10 text-amber-200 ring-amber-400/30",
};

const steps = [
  { icon: <AimOutlined />, title: "定政策", desc: "设定权益、固收、黄金、现金的目标比例，允许偏离、现金安全垫和卫星仓位上限。" },
  { icon: <TeamOutlined />, title: "看全家", desc: "把每位成员的基金账户、证券账户、且慢组合、余额宝和养老金汇成一本账，按市值看真实配置。" },
  { icon: <SyncOutlined />, title: "出计划", desc: "偏离超过允许带时，在指定的再平衡基金上按缺口分批买卖；注明在谁的账户、用谁的现金。" },
  { icon: <LineChartOutlined />, title: "做复盘", desc: "组合体检、收益来源和政策基准对比，看清今年的收益来自配置还是选基择时。" },
];

const features = [
  { icon: <PieChartOutlined />, title: "家庭资产再平衡", desc: "按市值缺口的 25% 分批执行，进入允许带后继续补到目标附近，避免长期停在边缘。" },
  { icon: <SafetyCertificateOutlined />, title: "现金安全垫优先", desc: "个人养老金等锁定资金不计入应急金；安全垫不足时自动暂停新增买入。" },
  { icon: <AlertOutlined />, title: "纪律化趋势退出", desc: "趋势破坏不论盈亏都减仓，止损只在刚跌破时提醒一次，选择持有后不再反复打扰。" },
  { icon: <ExperimentOutlined />, title: "复权净值与回测", desc: "自动补齐约 5 年历史净值并按分红复权，均线、回撤和组合回测才有统计意义。" },
  { icon: <LineChartOutlined />, title: "组合体检", desc: "按当前持仓回看近一年回撤与波动，列出贡献最多和拖累最多的基金。" },
  { icon: <RobotOutlined />, title: "AI 策略分析", desc: "使用你自己配置的模型与密钥，在浏览器端生成组合分析，结果仅供参考。" },
];

const principles = [
  { title: "规则先于观点", desc: "买卖由事先定好的规则触发，而不是由当天的情绪触发。" },
  { title: "不自动下单", desc: "系统只生成计划和理由，是否执行、执行多少由你决定。" },
  { title: "数据归你所有", desc: "开源自部署，数据只存在你自己的数据库里。" },
];

/* ---------- 页面组件 ---------- */

function StrategyPanel() {
  return (
    <div className="relative">
      <div className="absolute -inset-6 rounded-[32px] bg-gradient-to-br from-amber-300/20 via-sky-400/10 to-violet-500/20 blur-3xl" aria-hidden />
      <div className="relative rounded-3xl border border-white/10 bg-[#0b1222]/90 p-5 shadow-2xl shadow-black/40 backdrop-blur sm:p-6">
        <div className="mb-5 flex items-center justify-between gap-3">
          <div>
            <div className="text-xs tracking-[0.2em] text-amber-200/70">HOUSEHOLD POLICY</div>
            <div className="mt-1 text-lg font-semibold text-white">家庭资产配置</div>
          </div>
          <span className="whitespace-nowrap rounded-full bg-white/5 px-3 py-1 text-xs text-slate-300 ring-1 ring-white/10">示例数据</span>
        </div>

        <div className="space-y-4">
          {allocation.map((item) => (
            <div key={item.label}>
              <div className="mb-1.5 flex items-baseline justify-between text-sm">
                <span className="text-slate-200">{item.label}</span>
                <span className="text-slate-400">
                  <span className="font-medium text-white">{item.current.toFixed(1)}%</span> / 目标 {item.target}%
                </span>
              </div>
              <div className="relative h-2 rounded-full bg-white/5">
                <div className="h-2 rounded-full" style={{ width: `${item.current * 2}%`, background: item.color }} />
                <div className="absolute -top-1 h-4 w-0.5 rounded bg-white/70" style={{ left: `${item.target * 2}%` }} aria-hidden />
              </div>
            </div>
          ))}
        </div>

        <div className="mt-6 grid grid-cols-2 gap-3">
          {[{ name: "成员A", share: 54, tilt: "偏权益" }, { name: "成员B", share: 46, tilt: "偏固收" }].map((member) => (
            <div key={member.name} className="rounded-2xl border border-white/10 bg-white/[0.03] p-3">
              <div className="text-xs text-slate-400">{member.name}</div>
              <div className="mt-1 text-base font-semibold text-white">{member.share}%</div>
              <div className="text-xs text-slate-500">占家庭资产 · {member.tilt}</div>
            </div>
          ))}
        </div>

        <div className="mt-6">
          <div className="mb-3 flex items-center justify-between">
            <span className="text-sm font-medium text-white">今日家庭投资计划</span>
            <span className="text-xs text-emerald-300">可按计划执行</span>
          </div>
          <div className="space-y-2.5">
            {planItems.map((item) => (
              <div key={item.title} className="rounded-2xl border border-white/5 bg-white/[0.03] p-3">
                <div className="flex items-center gap-2">
                  <span className={`shrink-0 rounded-md px-2 py-0.5 text-[11px] ring-1 ${toneClass[item.tone]}`}>{item.tag}</span>
                  <span className="min-w-0 text-sm text-slate-100">{item.title}</span>
                </div>
                <div className="mt-1.5 text-xs leading-5 text-slate-400">{item.detail}</div>
              </div>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}

function SectionTitle({ eyebrow, title, desc }: { eyebrow: string; title: string; desc?: string }) {
  return (
    <div className="mx-auto mb-12 max-w-2xl text-center">
      <div className="text-xs font-medium tracking-[0.3em] text-amber-200/80">{eyebrow}</div>
      <h2 className="mt-3 text-3xl font-semibold tracking-tight text-white sm:text-4xl">{title}</h2>
      {desc && <p className="mt-4 text-base leading-7 text-slate-400">{desc}</p>}
    </div>
  );
}

function ExternalLink({ href, children, className = "" }: { href: string; children: React.ReactNode; className?: string }) {
  return (
    <a href={href} target="_blank" rel="noopener noreferrer" className={className}>
      {children}
    </a>
  );
}

export default function LandingPage() {
  const year = new Date().getFullYear();
  return (
    <div className="relative min-h-screen overflow-x-hidden bg-[#060a14] text-slate-200 antialiased">
      {/* 背景 */}
      <div className="pointer-events-none fixed inset-0" aria-hidden>
        <div className="absolute inset-0 bg-[radial-gradient(ellipse_80%_60%_at_50%_-10%,rgba(56,189,248,0.16),transparent_60%)]" />
        <div className="absolute inset-0 bg-[radial-gradient(ellipse_50%_40%_at_90%_10%,rgba(251,191,36,0.10),transparent_60%)]" />
        <div className="absolute inset-0 bg-[linear-gradient(to_right,rgba(255,255,255,0.03)_1px,transparent_1px),linear-gradient(to_bottom,rgba(255,255,255,0.03)_1px,transparent_1px)] bg-[size:56px_56px] [mask-image:radial-gradient(ellipse_70%_60%_at_50%_0%,#000_40%,transparent_100%)]" />
      </div>

      {/* 顶部导航 */}
      <header className="sticky top-0 z-50 border-b border-white/5 bg-[#060a14]/70 backdrop-blur-xl">
        <div className="mx-auto flex h-16 max-w-7xl items-center justify-between gap-4 px-5 sm:px-8">
          <Link href="/" className="flex items-center gap-3">
            <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-gradient-to-br from-amber-200 via-amber-400 to-amber-600 text-base font-bold text-[#1a1203] shadow-lg shadow-amber-500/20">豆</span>
            <span className="leading-tight">
              <span className="block text-base font-semibold text-white">{SITE.name}</span>
              <span className="hidden text-[11px] tracking-[0.2em] text-slate-500 sm:block">{SITE.englishName.toUpperCase()}</span>
            </span>
          </Link>
          <nav className="hidden items-center gap-8 text-sm text-slate-400 md:flex">
            <a href="#strategy" className="!text-slate-400 transition hover:!text-white">家庭策略</a>
            <a href="#features" className="!text-slate-400 transition hover:!text-white">核心能力</a>
            <a href="#deploy" className="!text-slate-400 transition hover:!text-white">开源部署</a>
            {SITE.authorLinks.map((link) => (
              <ExternalLink key={link.href} href={link.href} className="!text-slate-400 transition hover:!text-white">{link.label}</ExternalLink>
            ))}
          </nav>
          <div className="flex items-center gap-2">
            <ExternalLink href={SITE.repoUrl} className="flex h-9 w-9 items-center justify-center rounded-full text-lg !text-slate-300 ring-1 ring-white/10 transition hover:!text-white hover:ring-white/30">
              <GithubOutlined aria-label="GitHub" />
            </ExternalLink>
            <Link href="/auth/signin" className="rounded-full !bg-white px-4 py-2 text-sm font-medium !text-[#060a14] transition hover:!bg-amber-100">
              登录
            </Link>
          </div>
        </div>
      </header>

      <main className="relative">
        {/* Hero */}
        <section className="mx-auto grid max-w-7xl items-center gap-14 px-5 pb-20 pt-14 sm:px-8 lg:grid-cols-[1.05fr_0.95fr] lg:pt-24">
          <div>
            <div className="inline-flex items-center gap-2 rounded-full border border-amber-200/20 bg-amber-200/5 px-3 py-1 text-xs text-amber-100">
              <span className="h-1.5 w-1.5 rounded-full bg-amber-300" />
              开源 · 自部署 · 家庭资产策略平台
            </div>
            <h1 className="mt-6 text-[clamp(2.25rem,6vw,4.25rem)] font-semibold leading-[1.1] tracking-tight text-white">
              让全家的钱，
              <br />
              <span className="bg-gradient-to-r from-amber-100 via-amber-300 to-amber-500 bg-clip-text text-transparent">按同一套策略运转</span>
            </h1>
            <p className="mt-6 max-w-xl text-base leading-8 text-slate-400 sm:text-lg">
              把每位家庭成员的基金、证券、且慢组合和现金汇成一本账，按目标配置、现金安全垫和纪律化规则，每天给出清楚的分批计划与理由。
            </p>
            <div className="mt-9 flex flex-wrap items-center gap-3">
              <Link href="/auth/signin" className="group inline-flex items-center gap-2 rounded-full bg-gradient-to-r from-amber-200 to-amber-400 px-6 py-3 text-sm font-semibold !text-[#1a1203] shadow-lg shadow-amber-500/20 transition hover:brightness-105">
                进入平台 <ArrowRightOutlined className="transition group-hover:translate-x-0.5" />
              </Link>
              <ExternalLink href={SITE.repoUrl} className="inline-flex items-center gap-2 rounded-full px-6 py-3 text-sm font-medium !text-white ring-1 ring-white/15 transition hover:bg-white/5">
                <GithubOutlined /> 在 GitHub 部署
              </ExternalLink>
            </div>
            <ul className="mt-10 grid gap-3 text-sm text-slate-400 sm:grid-cols-3">
              {["数据只存你自己的库", "只出计划，不自动下单", "移动端随时查看"].map((text) => (
                <li key={text} className="flex items-center gap-2">
                  <CheckCircleFilled className="text-amber-300/80" /> {text}
                </li>
              ))}
            </ul>
          </div>
          <StrategyPanel />
        </section>

        {/* 关键规则 */}
        <section className="border-y border-white/5 bg-white/[0.02]">
          <div className="mx-auto grid max-w-7xl grid-cols-2 gap-px px-5 sm:px-8 lg:grid-cols-4">
            {[
              { value: "4 大类", label: "家庭目标配置" },
              { value: "25%", label: "按缺口分批再平衡" },
              { value: "15%", label: "刚跌破才提醒的止损线" },
              { value: "5 年", label: "复权历史净值" },
            ].map((item) => (
              <div key={item.label} className="py-8 text-center">
                <div className="text-2xl font-semibold text-white sm:text-3xl">{item.value}</div>
                <div className="mt-2 text-xs text-slate-500 sm:text-sm">{item.label}</div>
              </div>
            ))}
          </div>
        </section>

        {/* 家庭资产策略 */}
        <section id="strategy" className="mx-auto max-w-7xl scroll-mt-20 px-5 py-24 sm:px-8">
          <SectionTitle eyebrow="HOUSEHOLD STRATEGY" title="家庭资产策略，四步闭环" desc="先定边界，再看全貌，规则出计划，事后做复盘。每一步都有数字和理由，而不是感觉。" />
          <div className="grid gap-5 sm:grid-cols-2 lg:grid-cols-4">
            {steps.map((step, index) => (
              <div key={step.title} className="group relative rounded-3xl border border-white/10 bg-gradient-to-b from-white/[0.06] to-white/[0.01] p-6 transition hover:border-amber-200/30">
                <div className="flex items-center justify-between">
                  <span className="flex h-11 w-11 items-center justify-center rounded-2xl bg-amber-200/10 text-lg text-amber-200 ring-1 ring-amber-200/20">{step.icon}</span>
                  <span className="text-4xl font-semibold text-white/5 transition group-hover:text-amber-200/20">0{index + 1}</span>
                </div>
                <h3 className="mt-6 text-lg font-semibold text-white">{step.title}</h3>
                <p className="mt-3 text-sm leading-7 text-slate-400">{step.desc}</p>
              </div>
            ))}
          </div>
        </section>

        {/* 核心能力 */}
        <section id="features" className="mx-auto max-w-7xl scroll-mt-20 px-5 pb-24 sm:px-8">
          <SectionTitle eyebrow="CAPABILITIES" title="为长期的家庭财务而设计" />
          <div className="grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
            {features.map((feature) => (
              <div key={feature.title} className="rounded-3xl border border-white/10 bg-[#0b1222]/70 p-6 transition hover:-translate-y-0.5 hover:border-sky-300/30">
                <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-sky-300/10 text-sky-200 ring-1 ring-sky-300/20">{feature.icon}</span>
                <h3 className="mt-5 text-base font-semibold text-white">{feature.title}</h3>
                <p className="mt-2 text-sm leading-7 text-slate-400">{feature.desc}</p>
              </div>
            ))}
          </div>
        </section>

        {/* 决策原则 */}
        <section className="mx-auto max-w-7xl px-5 pb-24 sm:px-8">
          <div className="relative overflow-hidden rounded-[32px] border border-amber-200/15 bg-gradient-to-br from-amber-200/[0.08] via-transparent to-sky-400/[0.06] p-8 sm:p-12">
            <div className="text-xs font-medium tracking-[0.3em] text-amber-200/80">PRINCIPLES</div>
            <div className="mt-8 grid gap-8 md:grid-cols-3">
              {principles.map((item) => (
                <div key={item.title}>
                  <div className="text-xl font-semibold text-white">{item.title}</div>
                  <p className="mt-3 text-sm leading-7 text-slate-400">{item.desc}</p>
                </div>
              ))}
            </div>
          </div>
        </section>

        {/* 开源部署 */}
        <section id="deploy" className="mx-auto grid max-w-7xl scroll-mt-20 items-center gap-10 px-5 pb-24 sm:px-8 lg:grid-cols-2">
          <div>
            <div className="text-xs font-medium tracking-[0.3em] text-amber-200/80">OPEN SOURCE</div>
            <h2 className="mt-3 text-3xl font-semibold tracking-tight text-white sm:text-4xl">自己部署，自己掌控</h2>
            <p className="mt-4 text-base leading-7 text-slate-400">
              基于 Next.js、Prisma 和 MySQL。家庭成员、账户、目标配置和 AI 密钥都在页面里配置，代码里没有任何写死的个人信息。
            </p>
            <div className="mt-6 flex flex-wrap gap-3 text-sm text-slate-400">
              {[{ icon: <LockOutlined />, text: "数据库由你持有" }, { icon: <RobotOutlined />, text: "AI 使用你自己的密钥" }].map((item) => (
                <span key={item.text} className="inline-flex items-center gap-2 rounded-full bg-white/5 px-3 py-1.5 ring-1 ring-white/10">{item.icon}{item.text}</span>
              ))}
            </div>
            <ExternalLink href={SITE.repoUrl} className="mt-8 inline-flex items-center gap-2 rounded-full !bg-white px-6 py-3 text-sm font-semibold !text-[#060a14] transition hover:!bg-amber-100">
              <GithubOutlined /> 查看源码与部署文档
            </ExternalLink>
          </div>
          <div className="overflow-hidden rounded-3xl border border-white/10 bg-[#050813] shadow-2xl shadow-black/40">
            <div className="flex items-center gap-2 border-b border-white/5 px-4 py-3">
              <span className="h-2.5 w-2.5 rounded-full bg-rose-400/70" />
              <span className="h-2.5 w-2.5 rounded-full bg-amber-300/70" />
              <span className="h-2.5 w-2.5 rounded-full bg-emerald-400/70" />
              <span className="ml-2 text-xs text-slate-500">deploy.sh</span>
            </div>
            <pre className="overflow-x-auto p-5 text-[13px] leading-7 text-slate-300">
              <code>{`git clone ${SITE.repoUrl}.git
cd doumi-financial
cp .env.example .env   # 填写 DATABASE_URL 等配置
pnpm install
pnpm prisma migrate deploy
pnpm build && pnpm start`}</code>
            </pre>
          </div>
        </section>

        {/* CTA */}
        <section className="mx-auto max-w-7xl px-5 pb-24 sm:px-8">
          <div className="rounded-[32px] border border-white/10 bg-[#0b1222]/80 px-6 py-14 text-center sm:px-12">
            <h2 className="text-3xl font-semibold tracking-tight text-white sm:text-4xl">从今天开始，用规则管理家庭资产</h2>
            <p className="mx-auto mt-4 max-w-xl text-sm leading-7 text-slate-400">平台输出的是决策参考，不构成投资建议；所有买卖都需要你自己确认和执行。</p>
            <div className="mt-8 flex flex-wrap justify-center gap-3">
              <Link href="/auth/signin" className="inline-flex items-center gap-2 rounded-full bg-gradient-to-r from-amber-200 to-amber-400 px-7 py-3 text-sm font-semibold !text-[#1a1203] transition hover:brightness-105">
                进入平台 <ArrowRightOutlined />
              </Link>
            </div>
          </div>
        </section>
      </main>

      {/* 页脚 */}
      <footer className="relative border-t border-white/5">
        <div className="mx-auto flex max-w-7xl flex-col gap-6 px-5 py-10 text-sm text-slate-500 sm:px-8 md:flex-row md:items-center md:justify-between">
          <div>
            <div className="text-slate-300">{SITE.name} · {SITE.englishName}</div>
            <div className="mt-1 text-xs">© {year} · 开源家庭资产策略平台 · 内容仅供参考，不构成投资建议</div>
          </div>
          <div className="flex flex-wrap items-center gap-x-6 gap-y-3">
            {SITE.authorLinks.map((link, index) => (
              <ExternalLink key={link.href} href={link.href} className="inline-flex items-center gap-1.5 !text-slate-400 transition hover:!text-white">
                {index === 0 ? <BookOutlined /> : <GlobalOutlined />} {link.label}
              </ExternalLink>
            ))}
            <ExternalLink href={SITE.repoUrl} className="inline-flex items-center gap-1.5 !text-slate-400 transition hover:!text-white">
              <GithubOutlined /> GitHub
            </ExternalLink>
          </div>
        </div>
      </footer>
    </div>
  );
}
