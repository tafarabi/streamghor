import type { Row as RowT } from '@streamghor/core';
import { ChevronRight } from 'lucide-react';
import { useNavigate } from 'react-router-dom';
import { useLang } from '../lib/i18n';
import { TitleCard } from './TitleCard';
import { F, Zone } from './ui';

export function Row({ row }: { row: RowT }) {
  const lang = useLang();
  const nav = useNavigate();
  return (
    <Zone as="section" className="row-section mb-5 md:mb-9">
      <div className="mb-1 flex items-center justify-between px-4 md:px-12">
        <h2 className="flex items-center gap-2.5 text-[1.0625rem] font-bold tracking-tight md:text-2xl">
          <span className="h-4 w-1 rounded-full bg-brand md:h-6" />
          {lang === 'bn' ? row.titleBn : row.title}
        </h2>
        {row.id !== 'continue' && (
          <F
            onPress={() => nav('/browse/' + row.id)}
            className="flex items-center gap-0.5 rounded-lg px-2 py-1 text-[0.8125rem] font-semibold text-brand/90 hover:text-brand [&.is-focused]:bg-white [&.is-focused]:text-black"
          >
            {lang === 'bn' ? 'সব দেখুন' : 'See all'} <ChevronRight className="h-4 w-4" />
          </F>
        )}
      </div>
      <div className="no-scrollbar flex gap-3 overflow-x-auto scroll-smooth px-4 py-3 md:gap-4 md:px-12">
        {row.items.map((tt, i) => (
          <TitleCard key={tt.key} title={tt} index={i} />
        ))}
      </div>
    </Zone>
  );
}
