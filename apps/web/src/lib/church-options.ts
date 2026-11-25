export interface ChurchDepartmentOption {
  id: string;
  name: string;
}

export interface ChurchRoleOption {
  id: string;
  name: string;
  group: 'lideres' | 'escola_sabatina' | 'convidados';
}

export const CHURCH_DEPARTMENTS: readonly ChurchDepartmentOption[] = [
  { id: 'escola_sabatina', name: 'Escola Sabatina' },
  { id: 'ministerio_pessoal', name: 'Ministério Pessoal (MIPES)' },
  { id: 'ministerio_jovem', name: 'Ministério Jovem (JA)' },
  { id: 'desbravadores', name: 'Clube de Desbravadores' },
  { id: 'aventureiros', name: 'Clube de Aventureiros' },
  { id: 'ministerio_mulher', name: 'Ministério da Mulher' },
  { id: 'ministerio_crianca', name: 'Ministério da Criança' },
  { id: 'ministerio_adolescente', name: 'Ministério do Adolescente' },
  { id: 'ministerio_familia', name: 'Ministério da Família' },
  { id: 'musica_louvor', name: 'Ministério da Música e Louvor' },
  { id: 'comunicacao', name: 'Comunicação e Mídia' },
  { id: 'mordomia', name: 'Mordomia Cristã' },
  { id: 'asa', name: 'Ação Solidária Adventista (ASA)' },
  { id: 'saude', name: 'Ministério da Saúde' },
  { id: 'recepcao', name: 'Ministério da Recepção' },
  { id: 'publicacoes', name: 'Publicações e Espírito de Profecia' },
  { id: 'liberdade_religiosa', name: 'Liberdade Religiosa' },
  { id: 'possibilidades', name: 'Ministério das Possibilidades' },
  { id: 'educacao', name: 'Educação Adventista' },
  { id: 'ancionato', name: 'Ancionato' },
  { id: 'diaconato', name: 'Diaconato e Diaconisas' },
  { id: 'secretaria_tesouraria', name: 'Secretaria e Tesouraria' },
  { id: 'convidados_especiais', name: 'Convidados e Pregadores' },
] as const;

export const CHURCH_ROLES: readonly ChurchRoleOption[] = [
  { id: 'prof_es_adultos', name: 'Professor(a) Escola Sabatina — Adultos', group: 'escola_sabatina' },
  { id: 'prof_es_jovens', name: 'Professor(a) Escola Sabatina — Jovens', group: 'escola_sabatina' },
  { id: 'prof_es_adolescentes', name: 'Professor(a) Escola Sabatina — Adolescentes', group: 'escola_sabatina' },
  { id: 'prof_es_infantil', name: 'Professor(a) Escola Sabatina — Infantil', group: 'escola_sabatina' },
  { id: 'diretor_es', name: 'Diretor(a) da Escola Sabatina', group: 'escola_sabatina' },
  { id: 'lider_depto', name: 'Líder / Diretor(a) de Departamento', group: 'lideres' },
  { id: 'diretor_associado', name: 'Diretor(a) Associado(a)', group: 'lideres' },
  { id: 'anciao', name: 'Ancião / Anciã', group: 'lideres' },
  { id: 'diacono_diaconisa', name: 'Diácono / Diaconisa', group: 'lideres' },
  { id: 'tesoureiro_secretario', name: 'Secretário(a) / Tesoureiro(a)', group: 'lideres' },
  { id: 'pregador_convidado', name: 'Pregador(a) / Orador(a) Convidado(a)', group: 'convidados' },
  { id: 'musico_convidado', name: 'Cantor(a) / Músico Convidado(a)', group: 'convidados' },
  { id: 'visitante_especial', name: 'Convidado(a) Especial', group: 'convidados' },
] as const;

export function buildChurchMessage(deptId: string, roleId: string): string {
  const dept = CHURCH_DEPARTMENTS.find((d) => d.id === deptId)?.name ?? 'Igreja';
  const role = CHURCH_ROLES.find((r) => r.id === roleId)?.name ?? 'Líder';
  return `Gratidão e reconhecimento — ${dept} (${role}). Muito obrigado pela sua dedicação e bênção em nossa igreja!`;
}
