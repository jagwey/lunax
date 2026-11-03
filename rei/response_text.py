"""Remove internal emotion markers, preserving ordinary multilingual text."""
import re

def display_text(text):
    return re.sub(r"^\s*(?:[（(\[](?:평온|진지|기쁨|슬픔|화남|걱정|놀람|행복|중립|차분|생각|호기심|수줍음|수줍|기대)[）)\]]\s*)+", "", str(text))
