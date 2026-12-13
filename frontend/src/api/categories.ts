import type { Category, CategoryInput } from '../types';
import { api } from './client';

export async function listCategories(): Promise<Category[]> {
  const res = await api.get<Category[]>('/categories');
  return res.data;
}

export async function createCategory(input: CategoryInput): Promise<Category> {
  const res = await api.post<Category>('/categories', input);
  return res.data;
}

export async function updateCategory(id: string, input: CategoryInput): Promise<Category> {
  const res = await api.patch<Category>(`/categories/${encodeURIComponent(id)}`, input);
  return res.data;
}

export async function deleteCategory(id: string): Promise<void> {
  await api.delete(`/categories/${encodeURIComponent(id)}`);
}
