// Draf input yang dipelihara App agar tidak hilang saat UI dirender ulang
// (misalnya ketika scheduler mengirim snapshot baru di tengah pengetikan).

export interface TaskDraft {
  title: string;
  dueDate: string | null;
  error: string | null;
}

export function emptyDraft(): TaskDraft {
  return { title: '', dueDate: null, error: null };
}
