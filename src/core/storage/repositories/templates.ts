import { getDatabase, type PromptTemplate } from '@/core/storage/database';

/**
 * Built-in templates. Each one is a prompt that works with the small local
 * model: short, explicit and asking for a line-based answer where structure
 * matters. They are seeded once and can be duplicated but not deleted, so a
 * user cannot lose the library by accident.
 */
const BUILT_IN: Array<Omit<PromptTemplate, 'id' | 'createdAt' | 'isFavorite' | 'builtIn'>> = [
  {
    name: 'Summarise a research paper',
    category: 'Academic',
    description: 'Method, findings and limitations in plain language.',
    system:
      'You summarise academic papers for a working engineer. Stay factual, name the method and the measured result, and separate what the authors claim from what they show.',
    prompt:
      'Summarise this paper. Cover, in order: the problem it addresses, the method, the key measured results with numbers exactly as written, and the limitations the authors acknowledge. Do not add outside knowledge.',
  },
  {
    name: 'Extract report findings',
    category: 'Business',
    description: 'Numbers and conclusions, with nothing inferred.',
    system:
      'You extract findings from business reports. Quote figures exactly. If a figure is missing, write "not stated".',
    prompt:
      'List the findings in this report. One finding per line, starting with "Finding: ". Include every explicit number with its unit. Do not interpret or extrapolate.',
  },
  {
    name: 'Explain a complicated paragraph',
    category: 'Academic',
    description: 'Same meaning, simpler words, no added claims.',
    system:
      'You explain dense writing to a smart reader who is new to the subject. You never add facts that are not in the source.',
    prompt:
      'Rewrite the following paragraph in plain language. Keep every fact and every qualifier. Do not add examples that were not in the original.',
  },
  {
    name: 'Improve a professional email',
    category: 'Writing',
    description: 'Clearer, shorter, same tone of voice.',
    system:
      'You edit professional email. You keep the writer\'s meaning and level of formality, and you never invent commitments or deadlines.',
    prompt:
      'Rewrite this email to be clearer and more concise. Keep the greeting and sign-off. Do not add new information or promises. Return only the email.',
  },
  {
    name: 'Convert notes into action items',
    category: 'Meetings',
    description: 'Description, owner and deadline, only when stated.',
    system:
      'You convert meeting notes into action items. You never invent an owner or a deadline that is not written.',
    prompt:
      'List the action items in these notes as "ACTION: description | OWNER: name or NONE | DUE: date or NONE". Then list unresolved questions one per line starting with "QUESTION: ".',
  },
  {
    name: 'Compare two reports',
    category: 'Documents',
    description: 'What changed between two versions.',
    system:
      'You compare two documents and report only differences that are actually present in the text.',
    prompt:
      'Compare document A and document B. List what was added, what was removed, and what changed in meaning. Quote short phrases as evidence. If they are substantially the same, say so.',
  },
  {
    name: 'Create study notes',
    category: 'Academic',
    description: 'Concepts, definitions and revision questions.',
    system:
      'You create study notes from source material only. You never introduce definitions the source does not support.',
    prompt:
      'Produce study notes with three sections: "Concepts", "Definitions", and "Questions to revise" with three questions answerable from the text.',
  },
  {
    name: 'Extract important dates',
    category: 'Business',
    description: 'Every date and deadline, nothing invented.',
    system: 'You extract dates and quantities verbatim. You never infer a date.',
    prompt:
      'List every explicit date, deadline, amount and quantity in this document. Format each line as "VALUE — what it refers to — context". If none exist, reply "None stated".',
  },
  {
    name: 'Tighten a draft',
    category: 'Writing',
    description: 'Remove filler without losing meaning.',
    system: 'You tighten prose. You keep the author\'s voice and every factual claim.',
    prompt:
      'Rewrite this draft to remove filler and repetition. Target roughly 25% fewer words. Keep every fact, caveat and number. Return only the rewritten text.',
  },
  {
    name: 'Explain to a beginner',
    category: 'Academic',
    description: 'Plain-language explanation with no oversimplification.',
    system:
      'You explain technical material without jargon, but you keep the nuance that matters.',
    prompt:
      'Explain this material to someone with no background in the subject. Define any term you must use. Flag where the source is uncertain.',
  },
];

export async function seedTemplates(): Promise<void> {
  const db = getDatabase();
  const count = await db.templates.count();
  if (count > 0) return;

  const now = Date.now();
  await db.templates.bulkAdd(
    BUILT_IN.map((template, index) => ({
      ...template,
      id: `builtin-${index + 1}`,
      isFavorite: index < 3,
      builtIn: true,
      createdAt: now + index,
    })),
  );
}

export async function listTemplates(): Promise<PromptTemplate[]> {
  await seedTemplates();
  return getDatabase().templates.orderBy('createdAt').toArray();
}

export async function saveTemplate(template: PromptTemplate): Promise<void> {
  await getDatabase().templates.put(template);
}

export async function deleteTemplate(id: string): Promise<void> {
  const template = await getDatabase().templates.get(id);
  if (template?.builtIn) return;
  await getDatabase().templates.delete(id);
}

export async function duplicateTemplate(id: string): Promise<PromptTemplate | null> {
  const source = await getDatabase().templates.get(id);
  if (!source) return null;

  const copy: PromptTemplate = {
    ...source,
    id: crypto.randomUUID(),
    name: `${source.name} (copy)`,
    builtIn: false,
    createdAt: Date.now(),
  };

  await getDatabase().templates.put(copy);
  return copy;
}

export async function toggleFavorite(id: string): Promise<void> {
  const template = await getDatabase().templates.get(id);
  if (!template) return;
  await getDatabase().templates.update(id, { isFavorite: !template.isFavorite });
}

export const TEMPLATE_CATEGORIES = [
  'Academic',
  'Business',
  'Documents',
  'Research',
  'Productivity',
  'Writing',
  'Meetings',
] as const;
