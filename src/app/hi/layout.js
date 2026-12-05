import { Mukta } from 'next/font/google';
import LangShell from '@/components/hubs/LangShell';

// Devanagari headings only (Latin keeps Bricolage, see LangShell). One weight,
// no preload: a visitor on /wishes never pays for it.
const mukta = Mukta({ weight: '700', subsets: ['devanagari'], variable: '--font-mukta', display: 'swap', preload: false });

export default function HindiLayout({ children }) {
    return <LangShell lang="hi" className={mukta.variable}>{children}</LangShell>;
}
