export interface ChecklistItem {
    index: number;
    lineIndex: number;
    checked: boolean;
    text: string;
}
export declare function checklistItems(bodyMd: string): ChecklistItem[];
export declare function countChecklist(bodyMd: string): {
    checked: number;
    total: number;
};
export declare function toggleChecklistItem(bodyMd: string, itemIndex: number): {
    bodyMd: string;
    checked: boolean;
    text: string;
} | null;
//# sourceMappingURL=checklist.d.ts.map