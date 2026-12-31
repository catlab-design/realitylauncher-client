// Hand-drawn sort icons: angular outlines in the text colour with one brand-yellow part.
const YELLOW = "#ffe259";

const SHAPES: Record<string, React.ReactNode> = {
    relevance: (
        <>
            <path d="M12 3l9 9-9 9-9-9z" />
            <path d="M12 8.5l3.5 3.5-3.5 3.5L8.500 12z" fill={YELLOW} />
        </>
    ),
    downloads: (
        <>
            <path d="M9.5 3h5v7H18l-6 6.500L6 10h3.500z" fill={YELLOW} />
            <path d="M4 16v4.500h16V16" />
        </>
    ),
    follows: <path d="M7 4.500h2.500L12 7l2.500-2.500H17L21 8.500V12l-9 8.500L3 12V8.500z" fill={YELLOW} />,
    newest: (
        <>
            <path d="M10.500 4l2.200 6.300L19 12.500l-6.300 2.200L10.500 21l-2.200-6.300L2 12.500l6.300-2.200z" fill={YELLOW} />
            <path d="M18.500 3v5M16 5.500h5" />
        </>
    ),
    updated: (
        <>
            <path d="M4 11V7.500L7.500 4H17" />
            <path d="M15 1.500L19.500 4.200 15 7.500z" fill={YELLOW} />
            <path d="M20 13v3.500L16.500 20H7" />
            <path d="M9 16.500L4.500 19.800 9 22.500z" fill={YELLOW} />
        </>
    ),
};

export function SortIcon({ value }: { value: string }) {
    return (
        <svg aria-hidden="true" viewBox="0 0 24 24" className="w-5 h-5" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinejoin="miter" strokeLinecap="square">
            {SHAPES[value]}
        </svg>
    );
}
