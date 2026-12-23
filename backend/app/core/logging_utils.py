import re


def mask_rtsp(url: str) -> str:
    return re.sub(r"(rtsp://[^:/@]+:)[^@]*@", r"\1***@", url)
