import { describe, expect, it } from 'vitest';
import { melhorEdicao, simularCurso } from './sisuEngine';
import type { CursoSisu, EdicaoNotasUsuario, NotasEnem } from './sisuTypes';

const curso: CursoSisu = {
  id: 'teste',
  ies: 'IES de teste',
  iesSigla: 'TESTE',
  curso: 'Curso de teste',
  campus: 'Campus',
  cidade: 'Cidade',
  uf: 'SP',
  grau: 'Bacharelado',
  turno: 'Integral',
  pesos: { RED: 1, LC: 1, MT: 1, CN: 1, CH: 1 },
  vagasPorModalidade: { AC: 10 },
  cortesHistoricos: [],
  ilustrativo: true,
  fonte: 'Dados sintéticos de teste',
};

function edicao(ano: number, notas: Partial<NotasEnem> = {}, treineiro = false): EdicaoNotasUsuario {
  return { edicao: ano, treineiro, notas: { RED: 600, LC: 600, MT: 600, CN: 600, CH: 600, ...notas } };
}

describe('melhorEdicao — critérios do edital Sisu 2027', () => {
  it.each([
    ['Redação', { RED: 800 }, { RED: 700, LC: 700 }],
    ['Linguagens', { LC: 800 }, { LC: 700, MT: 700 }],
    ['Matemática', { MT: 800 }, { MT: 700, CN: 700 }],
    ['Natureza', { CN: 800 }, { CN: 700, CH: 700 }],
  ] satisfies [string, Partial<NotasEnem>, Partial<NotasEnem>][])(
    'prioriza %s num empate de média, mesmo se a edição for mais antiga',
    (_area, notas2025, notas2026) => {
      const resultado = melhorEdicao([edicao(2026, notas2026), edicao(2025, notas2025)], curso, false);
      expect(resultado.todasEdicoes.map(e => e.notaFinal)).toEqual([640, 640]);
      expect(resultado.melhor?.edicao).toBe(2025);
      expect(resultado.melhor).not.toHaveProperty('notas');
      expect(resultado.todasEdicoes[0]).not.toHaveProperty('notas');
    }
  );

  it('usa Humanas como último critério por área (peso zero mantém a média empatada)', () => {
    const semPesoCH = { ...curso, pesos: { ...curso.pesos, CH: 0 } };
    const resultado = melhorEdicao([edicao(2025, { CH: 700 }), edicao(2026)], semPesoCH, false);
    expect(resultado.todasEdicoes.map(e => e.notaFinal)).toEqual([600, 600]);
    expect(resultado.melhor?.edicao).toBe(2025);
  });

  it('usa o ano recente somente quando as cinco notas são iguais', () => {
    expect(melhorEdicao([edicao(2024), edicao(2026), edicao(2025)], curso, false).melhor?.edicao).toBe(2026);
  });

  it('prioriza média maior, ainda que a redação seja menor', () => {
    expect(melhorEdicao([edicao(2025, { RED: 800 }), edicao(2026, { RED: 700, LC: 710 })], curso, false).melhor?.edicao).toBe(2026);
  });

  it('preserva o peso do curso e os bônus', () => {
    const ponderado = { ...curso, pesos: { ...curso.pesos, RED: 2 }, bonusPercentual: 10 };
    const resultado = melhorEdicao([edicao(2025, { RED: 700 }), edicao(2026, { LC: 800 })], ponderado, true);
    expect(resultado.todasEdicoes[0].notaFinal).toBe(resultado.todasEdicoes[1].notaFinal);
    expect(resultado.melhor?.edicao).toBe(2025);
    expect(resultado.melhor?.notaFinal).toBeCloseTo((3800 / 6) * 1.1);
  });

  it('descarta treineiro, redação zero e anos fora do edital', () => {
    const resultado = melhorEdicao([
      edicao(2023, { RED: 1000 }), edicao(2024, { RED: 950 }, true),
      edicao(2026, { RED: 0 }), edicao(2025),
    ], curso, false);
    expect(resultado.melhor?.edicao).toBe(2025);
    expect(resultado.todasEdicoes.map(e => e.edicao)).toEqual([2026, 2025, 2024]);
    expect(resultado.todasEdicoes.filter(e => e.descartada)).toHaveLength(2);
  });

  it('preserva preferência por edição elegível conforme notas mínimas', () => {
    const comMinima = { ...curso, notasMinimasPorArea: { LC: 650 } };
    const resultado = melhorEdicao([edicao(2025, { RED: 800 }), edicao(2026, { RED: 700, LC: 700 })], comMinima, false);
    expect(resultado.melhor?.edicao).toBe(2026);
    expect(resultado.melhor?.elegibilidade.elegivel).toBe(true);
  });

  it('aplica a regra no resultado compartilhado pelo simulador', () => {
    const resultado = simularCurso([edicao(2025, { RED: 800 }), edicao(2026, { RED: 700, LC: 700 })], curso, 'AC', false);
    expect(resultado.melhorEdicao?.edicao).toBe(2025);
    expect(resultado.notaFinal).toBe(640);
  });
});
