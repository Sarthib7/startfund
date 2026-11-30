export const categoryKeys=["ai","web3","bio","agri","climate","research","student","open-source","fintech","devtools"] as const;
export type FundingCategory=typeof categoryKeys[number];
export const categoryLabels:Record<FundingCategory,string>={
 ai:"AI and machine learning",
 web3:"Web3 and crypto",
 bio:"Bio and life sciences",
 agri:"Agri and food",
 climate:"Climate and energy",
 research:"Research and deep tech",
 student:"Student founders",
 "open-source":"Open source",
 fintech:"Fintech",
 devtools:"DevTools and infrastructure",
};
const matchers:[FundingCategory,RegExp][]=[
 ["ai",/\b(?:ai|artificial intelligence|machine learning|\bml\b|llm|neural|computer vision)\b/i],
 ["web3",/\b(?:web3|crypto(?:currency)?|blockchain|defi|stablecoin|token(?:ization|ized)?|smart contracts?)\b/i],
 ["bio",/\b(?:bio(?:tech|technology|medical)?|life sciences?|health(?:care)?|med[- ]?tech|clinical|pharma|diagnostics?)\b/i],
 ["agri",/\b(?:agri(?:culture|tech)?|farming|food tech|food systems?|crop\w*|livestock)\b/i],
 ["climate",/\b(?:climate|energy|decarboni[sz]\w*|clean[- ]?tech|renewable|carbon|sustainability|manufacturing efficiency)\b/i],
 ["research",/\b(?:research|deep[- ]?tech|mathematics?|maths|physics|quantum|semiconductor\w*|robotics|space)\b/i],
 ["student",/\b(?:students?|student[- ]founder\w*|university|campus)\b/i],
 ["open-source",/\b(?:open[- ]source|oss|maintainers?)\b/i],
 ["fintech",/\b(?:fintech|financial technolog\w*|payments?|banking|lending|insurance|accounting)\b/i],
 ["devtools",/\b(?:developer tools?|devtools|infrastructure|cloud|saas|api platform\w*)\b/i],
];
export function inferCategories(text:string):FundingCategory[]{
 return matchers.filter(([,pattern])=>pattern.test(text)).map(([key])=>key);
}
export function categoriesFromTopics(topics:string[]|undefined,text=""):FundingCategory[]{
 return [...new Set(inferCategories([...(topics??[]),text].join(" ")))];
}
