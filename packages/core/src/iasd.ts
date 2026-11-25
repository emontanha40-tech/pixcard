export interface IasdDepartment {
  id: string;
  name: string;
  shortName: string;
  category: 'ensino' | 'lideranca' | 'ministerios' | 'jovens_clubes' | 'servico';
}

export interface IasdRole {
  id: string;
  name: string;
  group: 'escola_sabatina' | 'lideranca_depto' | 'oficiais' | 'equipe';
}

export interface IasdAwardOccasion {
  id: string;
  label: string;
}

export const IASD_DEPARTMENTS: readonly IasdDepartment[] = [
  { id: 'escola_sabatina', name: 'Escola Sabatina', shortName: 'Escola Sabatina', category: 'ensino' },
  { id: 'ministerio_pessoal', name: 'Ministério Pessoal (MIPES)', shortName: 'Ministério Pessoal', category: 'ministerios' },
  { id: 'ministerio_jovem', name: 'Ministério Jovem (JA)', shortName: 'Jovens (JA)', category: 'jovens_clubes' },
  { id: 'desbravadores', name: 'Clube de Desbravadores', shortName: 'Desbravadores', category: 'jovens_clubes' },
  { id: 'aventureiros', name: 'Clube de Aventureiros', shortName: 'Aventureiros', category: 'jovens_clubes' },
  { id: 'ministerio_mulher', name: 'Ministério da Mulher', shortName: 'Min. da Mulher', category: 'ministerios' },
  { id: 'ministerio_crianca', name: 'Ministério da Criança', shortName: 'Min. da Criança', category: 'ensino' },
  { id: 'ministerio_adolescente', name: 'Ministério do Adolescente', shortName: 'Min. Adolescente', category: 'ensino' },
  { id: 'ministerio_familia', name: 'Ministério da Família', shortName: 'Min. da Família', category: 'ministerios' },
  { id: 'musica_louvor', name: 'Ministério da Música e Louvor', shortName: 'Música e Louvor', category: 'ministerios' },
  { id: 'comunicacao_midia', name: 'Comunicação, Mídia e Sonoplastia', shortName: 'Comunicação', category: 'servico' },
  { id: 'mordomia', name: 'Mordomia Cristã', shortName: 'Mordomia Cristã', category: 'ministerios' },
  { id: 'asa', name: 'Ação Solidária Adventista (ASA)', shortName: 'ASA', category: 'servico' },
  { id: 'saude', name: 'Ministério da Saúde', shortName: 'Saúde', category: 'ministerios' },
  { id: 'recepcao', name: 'Ministério da Recepção', shortName: 'Recepção', category: 'servico' },
  { id: 'publicacoes', name: 'Publicações e Espírito de Profecia', shortName: 'Publicações', category: 'ensino' },
  { id: 'liberdade_religiosa', name: 'Liberdade Religiosa', shortName: 'Lib. Religiosa', category: 'ministerios' },
  { id: 'possibilidades', name: 'Ministério das Possibilidades', shortName: 'Possibilidades', category: 'servico' },
  { id: 'educacao', name: 'Educação Adventista', shortName: 'Educação', category: 'ensino' },
  { id: 'ancionato', name: 'Ancionato', shortName: 'Ancionato', category: 'lideranca' },
  { id: 'diaconato', name: 'Diaconato e Diaconisas', shortName: 'Diaconato', category: 'lideranca' },
  { id: 'secretaria_tesouraria', name: 'Secretaria e Tesouraria', shortName: 'Secretaria / Tesouraria', category: 'lideranca' },
] as const;

export const IASD_ROLES: readonly IasdRole[] = [
  // Destaque: Professores da Escola Sabatina
  { id: 'prof_es_adultos', name: 'Professor(a) da Escola Sabatina — Adultos', group: 'escola_sabatina' },
  { id: 'prof_es_jovens', name: 'Professor(a) da Escola Sabatina — Jovens', group: 'escola_sabatina' },
  { id: 'prof_es_adolescentes', name: 'Professor(a) da Escola Sabatina — Adolescentes / Juvenis', group: 'escola_sabatina' },
  { id: 'prof_es_infantil', name: 'Professor(a) da Escola Sabatina — Primários / Jardim / Rol', group: 'escola_sabatina' },
  { id: 'diretor_es', name: 'Diretor(a) da Escola Sabatina', group: 'escola_sabatina' },
  { id: 'coord_pg', name: 'Líder / Coordenador(a) de Pequenos Grupos (PG)', group: 'escola_sabatina' },
  // Destaque: Líderes de Departamentos
  { id: 'lider_depto', name: 'Líder / Diretor(a) de Departamento', group: 'lideranca_depto' },
  { id: 'diretor_associado', name: 'Diretor(a) Associado(a) de Departamento', group: 'lideranca_depto' },
  { id: 'conselheiro_clube', name: 'Conselheiro(a) / Instrutor(a) de Clube', group: 'lideranca_depto' },
  // Oficiais da Igreja
  { id: 'pastor_distrital', name: 'Pastor Distrital', group: 'oficiais' },
  { id: 'anciao', name: 'Ancião / Anciã', group: 'oficiais' },
  { id: 'diacono_diaconisa', name: 'Diácono / Diaconisa', group: 'oficiais' },
  { id: 'secretario', name: 'Secretário(a) da Igreja', group: 'oficiais' },
  { id: 'tesoureiro', name: 'Tesoureiro(a) da Igreja', group: 'oficiais' },
  // Equipe & Voluntários
  { id: 'voluntario_destaque', name: 'Membro / Voluntário(a) em Destaque', group: 'equipe' },
] as const;

export const IASD_AWARD_OCCASIONS: readonly IasdAwardOccasion[] = [
  { id: 'premiacao_lideranca', label: 'Premiação de Liderança' },
  { id: 'destaque_escola_sabatina', label: 'Destaque Escola Sabatina' },
  { id: 'dedicacao_trimestre', label: 'Dedicação no Trimestre' },
  { id: 'homenagem_departamento', label: 'Homenagem do Departamento' },
  { id: 'campanha_missao', label: 'Campanha / Missão' },
  { id: 'acao_solidaria', label: 'Ação Solidária (ASA)' },
] as const;

export function buildIasdAwardMessage(params: {
  departmentId: string;
  roleId: string;
  occasionId: string;
}): string {
  const dept = IASD_DEPARTMENTS.find((d) => d.id === params.departmentId);
  const role = IASD_ROLES.find((r) => r.id === params.roleId);
  const occasion = IASD_AWARD_OCCASIONS.find((o) => o.id === params.occasionId);

  const deptText = dept ? dept.name : 'Departamento da Igreja';
  const roleText = role ? role.name : 'Líder';
  const occText = occasion ? occasion.label : 'Reconhecimento';

  return `${occText} — ${deptText} (${roleText}). Muito obrigado pela sua dedicação e serviço fiel na obra de Deus.`;
}
