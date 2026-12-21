import type { APIRoute } from 'astro';
import { buildExports, EXPORT_FILES } from '../../build/exports';
import { loadProductionCatalog } from '../../build/production-catalog';

export function getStaticPaths() {
  const catalog = loadProductionCatalog();
  if (catalog.status !== 'valid') return [];
  const { files } = buildExports(catalog.data);
  return EXPORT_FILES.map(file => ({ params: { file }, props: { content: files[file] } }));
}

export const GET: APIRoute = ({ props, params }) => new Response(props.content, {
  headers: { 'Content-Type': params.file?.endsWith('.csv') ? 'text/csv; charset=utf-8' : 'application/json' },
});
