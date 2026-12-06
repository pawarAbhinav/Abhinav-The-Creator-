import React, { useMemo, useState } from 'react';
import type { NewsArticle, SentimentAnalysisResult } from '../shared/types';

interface NewsSentimentViewProps {
  news: NewsArticle[];
  onSelectSymbol: (symbol: string) => void;
}

const CATEGORIES: { id: 'ALL' | NewsArticle['category']; label: string }[] = [
  { id: 'ALL', label: 'All India Feeds' },
  { id: 'INDICES', label: 'Indices' },
  { id: 'STOCKS', label: 'NSE Equities' },
  { id: 'GOLD_SILVER', label: 'MCX Gold & Silver' },
  { id: 'FNO', label: 'NSE/BSE F&O' },
  { id: 'MACRO', label: 'RBI, FX & Energy' },
];

export const NewsSentimentView: React.FC<NewsSentimentViewProps> = ({
  news,
  onSelectSymbol,
}) => {
  const [category, setCategory] = useState<'ALL' | NewsArticle['category']>('ALL');
  const [customQuery, setCustomQuery] = useState('');
  const [analyzingId, setAnalyzingId] = useState<string | null>(null);
  const [analysisMap, setAnalysisMap] = useState<Record<string, SentimentAnalysisResult>>({});
  const [customResult, setCustomResult] = useState<SentimentAnalysisResult | null>(null);
  const [error, setError] = useState<string | null>(null);

  const filteredNews = useMemo(
    () => (category === 'ALL' ? news : news.filter((n) => n.category === category)),
    [news, category]
  );

  const runSentiment = async (id: string, payload: { title?: string; summary?: string; query?: string }) => {
    setAnalyzingId(id);
    setError(null);
    try {
      const res = await fetch('/api/news/sentiment', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || 'Sentiment analysis request failed');
      }
      if (id === 'custom') {
        setCustomResult(data as SentimentAnalysisResult);
      } else {
        setAnalysisMap((prev) => ({ ...prev, [id]: data as SentimentAnalysisResult }));
      }
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Unable to analyze news sentiment');
    } finally {
      setAnalyzingId(null);
    }
  };

  const renderResultBox = (res: SentimentAnalysisResult) => {
    const toneClass =
      res.sentiment === 'BULLISH'
        ? 'text-emerald-600 dark:text-emerald-400'
        : res.sentiment === 'BEARISH'
        ? 'text-rose-600 dark:text-rose-400'
        : 'text-amber-600 dark:text-amber-400';

    return (
      <div className="mt-3 pt-3 border-t border-slate-200 dark:border-slate-800 space-y-2 text-xs">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2 font-mono">
            <span className={`font-bold ${toneClass}`}>{res.sentiment}</span>
            <span className="text-slate-400">·</span>
            <span className="text-slate-700 dark:text-slate-300">
              Confidence {res.confidence}%
            </span>
            <span className="text-slate-400">·</span>
            <span className="text-slate-500 dark:text-slate-400">{res.impactHorizon}</span>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {res.affectedSymbols.map((sym) => (
              <button
                key={sym}
                type="button"
                onClick={() => onSelectSymbol(sym)}
                className="text-blue-600 dark:text-blue-400 hover:underline font-mono font-semibold"
              >
                {sym}
              </button>
            ))}
          </div>
        </div>
        <p className="text-slate-700 dark:text-slate-300 leading-relaxed">{res.summary}</p>
        {res.keyDrivers.length > 0 && (
          <div className="text-slate-500 dark:text-slate-400">
            Drivers: {res.keyDrivers.join(' · ')}
          </div>
        )}
        <div className="text-slate-800 dark:text-slate-200 font-medium">
          Algo Bias: {res.algoSignalRecommendation}
        </div>
      </div>
    );
  };

  return (
    <div className="space-y-4">
      {/* Custom Real-Time Headline & Catalyst Sentiment Analyzer */}
      <div className="bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-xl p-4">
        <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-slate-200 dark:border-slate-800">
          <div>
            <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100">
              Real-Time Indian Market &amp; Macro Sentiment Engine
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
              Evaluate breaking headlines, RBI policy updates, or earnings catalysts across NIFTY/SENSEX, NSE equities, MCX gold/silver, and F&amp;O.
            </p>
          </div>
        </div>

        <form
          onSubmit={(e) => {
            e.preventDefault();
            if (!customQuery.trim()) return;
            runSentiment('custom', { query: customQuery.trim() });
          }}
          className="mt-3 flex flex-col sm:flex-row gap-2"
        >
          <input
            type="text"
            value={customQuery}
            onChange={(e) => setCustomQuery(e.target.value)}
            placeholder="Paste an Indian market headline or macro thesis (e.g., RBI keeps repo rate steady as BANKNIFTY and MCX Gold rally)..."
            className="flex-1 px-3 py-2 text-sm rounded-lg bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-blue-500"
          />
          <button
            type="submit"
            disabled={analyzingId === 'custom' || !customQuery.trim()}
            className="px-4 py-2 text-xs font-semibold rounded-lg bg-blue-600 hover:bg-blue-700 text-white transition-colors whitespace-nowrap shrink-0 disabled:opacity-50"
          >
            {analyzingId === 'custom' ? 'Analyzing...' : 'Analyze Sentiment'}
          </button>
        </form>

        {error && (
          <div className="mt-3 px-3 py-2 rounded-lg bg-rose-500/10 border border-rose-500/30 text-xs text-rose-600 dark:text-rose-400">
            {error}
          </div>
        )}

        {customResult && renderResultBox(customResult)}
      </div>

      {/* Category Filter Bar */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-1 p-1 bg-slate-100 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg">
          {CATEGORIES.map((c) => (
            <button
              key={c.id}
              type="button"
              onClick={() => setCategory(c.id)}
              className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
                category === c.id
                  ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-white shadow-xs'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
              }`}
            >
              {c.label}
            </button>
          ))}
        </div>
        <span className="text-xs text-slate-500 dark:text-slate-400">
          {filteredNews.length} live market dispatches
        </span>
      </div>

      {/* India Market News Grid */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        {filteredNews.map((item) => {
          const aiRes = analysisMap[item.id];
          const baseColor =
            item.baselineSentiment === 'BULLISH'
              ? 'text-emerald-600 dark:text-emerald-400'
              : item.baselineSentiment === 'BEARISH'
              ? 'text-rose-600 dark:text-rose-400'
              : 'text-amber-600 dark:text-amber-400';

          return (
            <article
              key={item.id}
              className="bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-xl p-4 flex flex-col justify-between"
            >
              <div>
                <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-500 dark:text-slate-400 mb-1.5">
                  <span>
                    {item.source} · {new Date(item.publishedAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                  </span>
                  <span className={`font-mono font-semibold ${baseColor}`}>
                    {item.baselineSentiment}
                  </span>
                </div>
                <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100 leading-snug">
                  {item.title}
                </h3>
                <p className="text-xs text-slate-600 dark:text-slate-300 mt-2 leading-relaxed">
                  {item.summary}
                </p>
              </div>

              <div className="mt-4 pt-3 border-t border-slate-100 dark:border-slate-800/80 flex flex-wrap items-center justify-between gap-2">
                <div className="flex flex-wrap items-center gap-2 text-xs font-mono">
                  {item.relatedSymbols.map((sym) => (
                    <button
                      key={sym}
                      type="button"
                      onClick={() => onSelectSymbol(sym)}
                      className="text-slate-600 dark:text-slate-300 hover:text-blue-600 dark:hover:text-blue-400 underline-offset-2 hover:underline"
                    >
                      {sym}
                    </button>
                  ))}
                </div>
                <button
                  type="button"
                  onClick={() => runSentiment(item.id, { title: item.title, summary: item.summary })}
                  disabled={analyzingId === item.id}
                  className="px-3 py-1.5 text-xs font-medium rounded-lg border border-slate-200 dark:border-slate-700 text-slate-800 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors whitespace-nowrap shrink-0 disabled:opacity-50"
                >
                  {analyzingId === item.id ? 'Analyzing...' : 'Analyze Sentiment'}
                </button>
              </div>

              {aiRes && renderResultBox(aiRes)}
            </article>
          );
        })}
      </div>
    </div>
  );
};
