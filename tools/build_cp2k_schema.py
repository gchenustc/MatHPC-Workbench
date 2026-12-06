"""Extract CP2K 9.1 keyword metadata from the official executable's --xml output."""
from pathlib import Path
import argparse
import json
import re
import xml.etree.ElementTree as ET


def extract(xml_file):
    # CP2K defines legacy HTML entities in an internal DTD. The dataset uses
    # names, types and values only, so strip the DTD before parsing local XML.
    raw = xml_file.read_bytes().decode("iso-8859-1")
    raw = re.sub(r"<\?xml[^>]+\?>", "", raw, count=1)
    raw = re.sub(r"<!DOCTYPE [\s\S]*?\]>", "", raw, count=1)
    raw = re.sub(r"&(?!amp;|lt;|gt;|apos;|quot;|#)[A-Za-z]\w*;", " ", raw)
    root = ET.fromstring(raw)
    version = root.findtext("CP2K_VERSION", "")
    if version.strip() != "CP2K version 9.1":
        raise ValueError("Expected the CP2K 9.1 input XML file")
    definitions = []
    ids = {}
    paths = []

    def recurse(section, parents):
        name = section.findtext("NAME", "").strip()
        chain = [*parents, name]
        keywords = []
        for item in section.findall("KEYWORD"):
            if item.get("removed") == "yes":
                continue
            key = next((node.text.strip() for node in item.findall("NAME")
                        if node.text and node.get("type") == "default"), "")
            if not key:
                continue
            dtype = item.find("DATA_TYPE")
            enums = [] if dtype is None else [
                value.text.strip() for value in dtype.findall("ENUMERATION[@strict='yes']/ITEM/NAME")
                if value.text
            ]
            aliases = [node.text.strip() for node in item.findall("NAME")
                       if node.text and node.get("type") not in (None, "default")]
            data = (key, dtype.get("kind", "") if dtype is not None else "",
                    int(dtype.findtext("N_VAR", "0")) if dtype is not None else 0,
                    item.findtext("DEFAULT_VALUE", "").strip(),
                    item.findtext("DEFAULT_UNIT", "").strip(),
                    item.get("repeats") == "yes", tuple(aliases), tuple(enums))
            if data not in ids:
                ids[data] = len(definitions)
                definitions.append(data)
            keywords.append(ids[data])
        paths.append(("/".join(chain), section.get("repeats") == "yes",
                      section.find("SECTION_PARAMETERS") is not None, keywords))
        for nested in section.findall("SECTION"):
            recurse(nested, chain)

    for section in root.findall("SECTION"):
        recurse(section, [])
    return {"version": "9.1", "revision": root.findtext("COMPILE_REVISION", "").strip(),
            "sections": paths, "keywords": definitions}


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("xml", type=Path, help="cp2k_input.xml from cp2k.ssmp --xml")
    parser.add_argument("output", type=Path)
    args = parser.parse_args()
    schema = extract(args.xml)
    args.output.write_text(json.dumps(schema, ensure_ascii=True, separators=(",", ":")) + "\n", encoding="utf-8")
    print(f"{len(schema['sections'])} sections, {len(schema['keywords'])} distinct keyword definitions")
