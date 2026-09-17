import requests

def verify_gemini_key(api_key: str) -> bool:
    url = f"https://generativelanguage.googleapis.com/v1beta/models?key={api_key}"
    
    try:
        response = requests.get(url, timeout=10)
        if response.status_code == 200:
            print("✅ Success: API key is valid and working!")
            return True
        else:
            error_msg = response.json().get("error", {}).get("message", "Unknown error")
            print(f"❌ Invalid Key ({response.status_code}): {error_msg}")
            return False
    except requests.RequestException as e:
        print(f"⚠️ Connection error: {e}")
        return False

# Test your key
verify_gemini_key("AIzaSyC6SY2L9mLqW5ZBa3e5utr6Q4jLa4RMsVA")
