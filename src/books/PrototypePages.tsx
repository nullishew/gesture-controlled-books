// Provides five notebooks and their printed pages and sculptures.
/* oxlint-disable react/only-export-components */
import { Suspense } from 'react';
import type { ReactElement } from 'react';
import { createBookMotion, PageHTML } from '../components/Book';
import type { PageContent, PageProps, Workbook } from '../components/Book';
import { HandSculpture, ShapeArrangement, MathSculpture } from './NotebookModels';

export const mashPages = [
  {
    title: 'lkfjnhckvjnbdfsuihuierojgsdf',
    paragraphs: [
      'hgtrerdcdtgvcxdcfdfvg vvvvfcmmkkiiuytfvvb hhhhgiuikkkyuuioo',
    ],
  },
  {
    title: 'asdasdasdfwetrwesrdfs',
    paragraphs: [
      'mmnbop plkjjnnhgvc xzxdxdfgbgbbg gytflllplkmjmmjh uhgtrddedf dftrdewaawsd rewqaskookrrrfvfttj mnjujjhnnmkjjnhbppplllloii',
      'kqawe wwejioinbnmbjmnbhjuji uijhiokllolkl okkiugt trwqqwwwlpopooopokkkklk kixsxkiuhjjji iopoppo',
    ],
  },
  {
    title: 'kollokoioiuqwawaaqqwbbvfdf',
    paragraphs: [
      'dccdeewewqawqqwaqqqwqqasxs azaazxd xokokjjiuuuklopnhn',
    ],
  },
];

const introduction = 'A small collection of spatial studies. Turn the pages, compare the models and tilt the book to find another view.';
const mashTitle = 'asldkfgejwriuosghnkjdgndkjfgn';

// Prints a title and the shapes triangle on the front exterior.
export function FrontCover({ opacity, title = 'hands' }: PageProps & { title?: string }): ReactElement {
  return <PageHTML opacity={opacity}><div className={`cover-content${title === mashTitle ? ' cover-mash' : ''}`}>
    <h1>{title}</h1>
    {title === 'shapes' && <svg className="cover-triangle" viewBox="0 0 300 300" xmlns="http://www.w3.org/2000/svg"><path d="M150 35 L275 260 L25 260 Z" fill="none" stroke="currentColor" strokeWidth="8" strokeLinejoin="round" /></svg>}
  </div></PageHTML>;
}

// Keeps the old mixed content available for the filler book.
export function TextPage({ opacity }: PageProps): ReactElement {
  return <PageHTML opacity={opacity}><h1>Look from another angle</h1><p>Pinch the reading book and move your hand up or down to adjust the view.</p><p>Swipe from the right side to move forward. Swipe from the left side to revisit a study.</p></PageHTML>;
}

export function ModelPage({ opacity }: PageProps): ReactElement {
  return <><Suspense fallback={null}><HandSculpture opacity={opacity} pose="peace" /></Suspense>
    <PageHTML opacity={opacity}><p className="model-caption">{introduction}</p></PageHTML></>;
}

export function ModelsPage({ opacity }: PageProps): ReactElement {
  return <><ShapeArrangement opacity={opacity} kind={1} />
    <PageHTML opacity={opacity}><p className="model-caption">Compare the two silhouettes. Which details become clearer when you tilt the page?</p></PageHTML></>;
}

// Displays fixed typing fragments in four alternating page layouts.
function mashPage(index: number): PageContent {
  const { title, paragraphs } = mashPages[index];
  const layout = index % 4;
  return function MashPage(props): ReactElement {
    return <PageHTML {...props}><div className={`mash-page mash-${layout}`}>
      <h1>{title}</h1>
      {paragraphs.map((paragraph, paragraphIndex) => <p key={paragraphIndex} className={layout === 2 && paragraphIndex === 1 ? 'mash-aside' : undefined}>{paragraph}</p>)}
    </div></PageHTML>;
  };
}

const lorem = [
  'Lorem ipsum dolor sit amet, consectetur adipiscing elit. Donec vel urna eget neque placerat aliquet. Nulla facilisi. Sed tempor, libero sed porta consequat, erat nibh varius sem, vel tincidunt ipsum neque vitae lorem.',
  'Praesent ut lacus. Suspendisse potenti. Mauris interdum, justo sed malesuada mollis, neque arcu posuere velit, non feugiat erat nisl vitae purus.',
  'Duis aute irure dolor in reprehenderit in voluptate velit esse cillum dolore eu fugiat nulla pariatur. Excepteur sint occaecat cupidatat non proident, sunt in culpa qui officia deserunt mollit anim id est laborum.',
];

function loremPage(index: number): PageContent {
  return function LoremPage(props): ReactElement {
    return <PageHTML {...props}><div className={`lorem-page lorem-${index}`}>
      <h1>{['lorem ipsum', 'dolor sit', 'etc.', 'ipsum'][index]}</h1>
      <p>{lorem[index % lorem.length]}</p>{index % 2 === 0 && <p>{lorem[(index + 1) % lorem.length]}</p>}
    </div></PageHTML>;
  };
}

// Pairs stable page components into physical sheets in reading order.
export function createPlaceholderBooks(): Workbook[] {
  const poses = ['ok', 'peace', 'middle', 'touch'] as const;
  const handPages = poses.map(pose => function HandPage(props: PageProps): ReactElement {
    return <Suspense fallback={null}><HandSculpture {...props} pose={pose} /></Suspense>;
  });
  const shapes = Array.from({ length: 6 }, (_, kind) => function ShapePage(props: PageProps): ReactElement {
    return <ShapeArrangement {...props} kind={kind} />;
  });
  const math = Array.from({ length: 3 }, (_, kind) => [
    function MathPage(props: PageProps): ReactElement { return <MathSculpture {...props} kind={kind} />; },
    function BlankPage(): null { return null; },
  ]).flat();
  const definitions: { title: string; pages: PageContent[] }[] = [
    { title: 'hands', pages: handPages },
    { title: 'shapes', pages: shapes },
    { title: mashTitle, pages: [...mashPages.map((_, index) => mashPage(index)), function BlankPage(): null { return null; }] },
    { title: 'hmm', pages: math },
    { title: 'stuff', pages: [ModelPage, loremPage(0), TextPage, loremPage(1), ModelsPage, loremPage(2), ModelPage, loremPage(3)] },
  ];
  return definitions.map(({ title, pages }) => {
    const sheets = Array.from({ length: pages.length / 2 }, (_, index) => ({ front: pages[index * 2], back: pages[index * 2 + 1] }));
    const Front = (props: PageProps): ReactElement => <FrontCover {...props} title={title} />;
    return { sheets, motion: createBookMotion(sheets.length), cover: { Front } };
  });
}
