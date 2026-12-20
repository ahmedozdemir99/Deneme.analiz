export type OutcomeReport = {
  title: string;
  scopeLine: string;
  summary: string;
  participantRatio: boolean;
  groups: { title: string; rows: { text: string; cells: string[] }[] }[];
  empty: string;
  footer: string[];
};

export const outcomeColumns = (participantRatio: boolean) => participantRatio
  ? { labels: ['Kazanım', 'Başarı'], widths: [78, 22] }
  : { labels: ['Kazanım', 'Doğru / Toplam', 'Yanlış', 'Boş', 'Başarı'], widths: [57, 13, 10, 8, 12] };
