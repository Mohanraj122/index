import sys
import os

# Add project root to path so backend imports work properly
sys.path.append(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))

from backend.main import app
