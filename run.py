import os
import sys
import subprocess
import webbrowser
import threading
import time

def open_browser():
    # Wait for the FastAPI server to initialize
    time.sleep(2.0)
    print("\n[Antigravity] Opening S/R Quant Dashboard in your browser...")
    webbrowser.open("http://localhost:8000/")

def run_app():
    # Determine the correct python executable inside virtual environment
    if os.name == 'nt':  # Windows
        python_exe = os.path.join(".venv", "Scripts", "python.exe")
    else:  # Unix/macOS
        python_exe = os.path.join(".venv", "bin", "python")
        
    if not os.path.exists(python_exe):
        print(f"[Error] Virtual environment python not found at {python_exe}.")
        print("Please verify the setup or recreate the virtual environment.")
        sys.exit(1)
        
    print("[Antigravity] Starting FastAPI backend on http://localhost:8000...")
    
    # Start the browser thread
    threading.Thread(target=open_browser, daemon=True).start()
    
    # Run the Uvicorn server using the venv's python
    try:
        # Serve the app via uvicorn with hot-reload enabled
        cmd = [python_exe, "-m", "uvicorn", "backend.main:app", "--host", "127.0.0.1", "--port", "8000", "--reload"]
        subprocess.run(cmd)
    except KeyboardInterrupt:
        print("\n[Antigravity] Server stopped by user.")
    except Exception as e:
        print(f"\n[Error] Failed to start server: {e}")

if __name__ == "__main__":
    run_app()
